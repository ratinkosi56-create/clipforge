// Local stand-in for the Supabase HTTP APIs (REST via a PostgREST-compatible subset, GoTrue subset, Storage + tus).
// Runs on top of a REAL Postgres with the project's REAL migrations, roles and RLS policies.
// It is a test double: it does not prove Supabase's own services behave the same way.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { Server as TusServer, MemoryLocker } from "@tus/server";
import { FileStore } from "@tus/file-store";
import { sign, verify } from "./jwt.mjs";

const PORT = Number(process.env.PORT || 54321);
const SECRET = process.env.JWT_SECRET || "harness-secret-harness-secret-harness";
const DATA = process.env.DATA_DIR || "/tmp/cf-harness-data";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL || "postgres://postgres@/cf_test?host=/tmp&port=5544", max: 10 });
fs.mkdirSync(DATA, { recursive: true });
const BASE = `http://127.0.0.1:${PORT}`;

export const keys = {
  anon: sign({ role: "anon", iss: "harness", exp: 4e9 }, SECRET),
  service: sign({ role: "service_role", iss: "harness", exp: 4e9 }, SECRET),
};
export const userToken = (u, ttl = 86400) => sign({ sub: u.id, email: u.email, role: "authenticated", aud: "authenticated", user_metadata: u.raw_user_meta_data ?? {}, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + ttl }, SECRET);

// ---------------------------------------------------------------- helpers
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS", "Access-Control-Expose-Headers": "*" };
const send = (res, code, body, headers = {}) => {
  const isBuf = Buffer.isBuffer(body);
  res.writeHead(code, { ...CORS, ...(isBuf || body === undefined ? {} : { "Content-Type": "application/json" }), ...headers });
  res.end(body === undefined ? undefined : isBuf ? body : JSON.stringify(body));
};
const readBody = async (req) => { const c = []; for await (const x of req) c.push(x); return Buffer.concat(c); };
const ident = (s) => { if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s)) throw httpErr(400, "PGRST100", `bad identifier ${s}`); return `"${s}"`; };
const httpErr = (status, code, message) => Object.assign(new Error(message), { status, pgrst: code });

function who(req) {
  const tok = (req.headers.authorization || "").replace(/^Bearer\s+/i, "") || req.headers.apikey;
  const c = verify(tok, SECRET);
  if (!c) return null;
  return { role: c.role === "service_role" ? "service_role" : c.role === "authenticated" ? "authenticated" : "anon", sub: c.sub ?? null, claims: c };
}

/** Run fn in a transaction with the caller's Postgres role and JWT claims, exactly like PostgREST does. */
async function asRole(w, fn) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(`set local role ${w.role}`);
    await client.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)", [w.sub ?? "", JSON.stringify(w.claims)]);
    const out = await fn(client);
    await client.query("commit");
    return out;
  } catch (e) { await client.query("rollback").catch(() => {}); throw e; } finally { client.release(); }
}

// ---------------------------------------------------------------- PostgREST subset
const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);
function buildWhere(sp, params) {
  const parts = [];
  for (const [k, v] of sp) {
    if (RESERVED.has(k)) continue;
    if (k === "or" || k === "and") throw httpErr(400, "PGRST100", "harness: or/and filters not implemented");
    let op = v, neg = false;
    if (op.startsWith("not.")) { neg = true; op = op.slice(4); }
    const dot = op.indexOf("."); const name = op.slice(0, dot), val = op.slice(dot + 1);
    const col = ident(k); let c;
    const push = (x) => { params.push(x); return `$${params.length}`; };
    switch (name) {
      case "eq": c = `${col}::text = ${push(val)}`; break;
      case "neq": c = `${col}::text <> ${push(val)}`; break;
      case "gt": c = `${col} > ${push(val)}`; break; case "gte": c = `${col} >= ${push(val)}`; break;
      case "lt": c = `${col} < ${push(val)}`; break; case "lte": c = `${col} <= ${push(val)}`; break;
      case "like": c = `${col}::text like ${push(val.replace(/\*/g, "%"))}`; break;
      case "ilike": c = `${col}::text ilike ${push(val.replace(/\*/g, "%"))}`; break;
      case "is": c = val === "null" ? `${col} is null` : val === "true" ? `${col} is true` : `${col} is false`; break;
      case "in": {
        const inner = val.replace(/^\(/, "").replace(/\)$/, "");
        const items = inner.match(/"([^"]*)"|[^,]+/g)?.map((s) => s.replace(/^"|"$/g, "")) ?? [];
        c = `${col}::text = any (${push(items)}::text[])`; break;
      }
      default: throw httpErr(400, "PGRST100", `harness: operator ${name} not implemented`);
    }
    parts.push(neg ? `not (${c})` : c);
  }
  return parts.length ? ` where ${parts.join(" and ")}` : "";
}
function selectList(sel) {
  if (!sel || sel === "*") return "*";
  if (sel.includes("(")) throw httpErr(400, "PGRST100", "harness: embedded resources not implemented");
  return sel.split(",").map((c) => { const [a, b] = c.includes(":") ? c.split(":") : [null, c]; return a ? `${ident(b.trim())} as ${ident(a.trim())}` : ident(c.trim()); }).join(", ");
}
function orderBy(sp) {
  const o = sp.get("order"); if (!o) return "";
  return " order by " + o.split(",").map((t) => { const [c, ...m] = t.split("."); return `${ident(c)} ${m.includes("desc") ? "desc" : "asc"}${m.includes("nullsfirst") ? " nulls first" : m.includes("nullslast") ? " nulls last" : ""}`; }).join(", ");
}

function pgError(e, w) {
  if (e.pgrst) return { status: e.status, body: { code: e.pgrst, message: e.message, details: null, hint: null } };
  const code = e.code || "";
  let status = 400;
  if (code === "42501") status = w.role === "anon" ? 401 : 403;
  else if (code === "23505" || code === "23503") status = 409;
  else if (code === "42P01") status = 404;
  return { status, body: { code, message: e.message, details: e.detail ?? null, hint: e.hint ?? null } };
}

async function rest(req, res, url, w) {
  if (!w) return send(res, 401, { message: "Invalid API key" });
  const seg = url.pathname.replace(/^\/rest\/v1\//, "").split("/");
  const sp = url.searchParams, prefer = String(req.headers.prefer || "");
  const wantsObject = /vnd\.pgrst\.object\+json/.test(String(req.headers.accept || ""));
  const wantsCount = /count=exact/.test(prefer), wantsRep = /return=representation/.test(prefer);
  try {
    if (seg[0] === "rpc") {
      const fn = ident(seg[1]); const args = req.method === "GET" ? Object.fromEntries(sp) : JSON.parse((await readBody(req)).toString() || "{}");
      return await asRole(w, async (c) => {
        const meta = (await c.query("select p.proretset, p.prorettype::regtype::text as t from pg_proc p where p.proname = $1 and p.pronamespace = 'public'::regnamespace", [seg[1]])).rows[0];
        if (!meta) throw httpErr(404, "PGRST202", `Could not find the function public.${seg[1]}`);
        const keys = Object.keys(args), params = keys.map((k) => args[k]);
        const call = `${fn}(${keys.map((k, i) => `${ident(k)} := $${i + 1}`).join(", ")})`;
        if (meta.t === "void") { await c.query(`select ${call}`, params); return send(res, 204); }
        if (meta.proretset) { const r = await c.query(`select coalesce(json_agg(t), '[]'::json) as r from ${call} t`, params); return send(res, 200, r.rows[0].r); }
        const r = await c.query(`select to_json(${call}) as r`, params); return send(res, 200, r.rows[0].r);
      });
    }
    const table = ident(seg[0]);
    return await asRole(w, async (c) => {
      const params = [];
      if (req.method === "GET" || req.method === "HEAD") {
        const where = buildWhere(sp, params);
        let total = null;
        if (wantsCount) total = Number((await c.query(`select count(*) from ${table}${where}`, params)).rows[0].count);
        if (req.method === "HEAD") return send(res, 200, undefined, { "Content-Range": `*/${total ?? "*"}` });
        let q = `select ${selectList(sp.get("select"))} from ${table}${where}${orderBy(sp)}`;
        if (sp.get("limit")) q += ` limit ${Number(sp.get("limit"))}`;
        if (sp.get("offset")) q += ` offset ${Number(sp.get("offset"))}`;
        const rows = (await c.query(`select coalesce(json_agg(t), '[]'::json) as r from (${q}) t`, params)).rows[0].r;
        const hdr = { "Content-Range": `${rows.length ? `0-${rows.length - 1}` : "*"}/${total ?? "*"}` };
        if (wantsObject) return rows.length === 1 ? send(res, 200, rows[0], hdr) : send(res, 406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${rows.length} rows`, hint: null });
        return send(res, 200, rows, hdr);
      }
      const body = JSON.parse((await readBody(req)).toString() || "null");
      const ret = wantsRep ? ` returning ${selectList(sp.get("select"))}` : "";
      let rows;
      if (req.method === "POST") {
        const arr = Array.isArray(body) ? body : [body];
        const cols = [...new Set(arr.flatMap((r) => Object.keys(r)))];
        if (!cols.length) throw httpErr(400, "PGRST102", "empty body");
        const cl = cols.map(ident).join(", ");
        let q = `insert into ${table} (${cl}) select ${cl} from json_populate_recordset(null::${table}, $1::json)`;
        if (/resolution=merge-duplicates/.test(prefer)) {
          const conflict = (sp.get("on_conflict") || "id").split(",").map(ident).join(", ");
          q += ` on conflict (${conflict}) do update set ${cols.map((k) => `${ident(k)} = excluded.${ident(k)}`).join(", ")}`;
        }
        rows = (await c.query(q + ret, [JSON.stringify(arr)])).rows;
        return wantsRep ? (wantsObject ? send(res, 201, rows[0]) : send(res, 201, rows)) : send(res, 201);
      }
      if (req.method === "PATCH") {
        const cols = Object.keys(body); params.push(JSON.stringify(body));
        const where = buildWhere(sp, params);
        const r = await c.query(`update ${table} set (${cols.map(ident).join(", ")}) = (select ${cols.map(ident).join(", ")} from json_populate_record(null::${table}, $1::json))${where}${ret}`, params);
        return wantsRep ? send(res, 200, wantsObject ? r.rows[0] : r.rows) : send(res, 204);
      }
      if (req.method === "DELETE") {
        const where = buildWhere(sp, params);
        const r = await c.query(`delete from ${table}${where}${ret}`, params);
        return wantsRep ? send(res, 200, r.rows) : send(res, 204);
      }
      return send(res, 405, { message: "method not allowed" });
    });
  } catch (e) { const { status, body } = pgError(e, w); return send(res, status, body); }
}

// ---------------------------------------------------------------- GoTrue subset
const userJson = (u) => ({ id: u.id, aud: "authenticated", role: "authenticated", email: u.email, user_metadata: u.raw_user_meta_data ?? {}, app_metadata: { provider: "email" }, created_at: new Date().toISOString() });
const session = (u) => { const t = userToken(u); return { access_token: t, token_type: "bearer", expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, refresh_token: `rt-${u.id}`, user: userJson(u) }; };
async function auth(req, res, url, w) {
  const p = url.pathname.replace(/^\/auth\/v1/, "");
  const body = req.method === "POST" ? JSON.parse((await readBody(req)).toString() || "{}") : {};
  if (p === "/user" && req.method === "GET") {
    if (!w || w.role !== "authenticated") return send(res, 401, { code: 401, msg: "invalid JWT" });
    const u = (await pool.query("select * from auth.users where id = $1", [w.sub])).rows[0];
    return u ? send(res, 200, userJson(u)) : send(res, 403, { msg: "user not found" });
  }
  if (p === "/signup") {
    try {
      const u = (await pool.query("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning *", [body.email, JSON.stringify(body.data ?? {})])).rows[0];
      await pool.query("insert into auth.passwords values ($1, $2)", [u.id, body.password]);
      return send(res, 200, session(u)); // harness auto-confirms; real Supabase may require email confirmation
    } catch (e) { return send(res, 422, { code: 422, msg: e.code === "23505" ? "User already registered" : e.message }); }
  }
  if (p === "/token") {
    const grant = url.searchParams.get("grant_type");
    if (grant === "password") {
      const r = await pool.query("select u.* from auth.users u join auth.passwords pw on pw.user_id = u.id where u.email = $1 and pw.password = $2", [body.email, body.password]);
      return r.rows[0] ? send(res, 200, session(r.rows[0])) : send(res, 400, { error: "invalid_grant", error_description: "Invalid login credentials" });
    }
    if (grant === "refresh_token") {
      const id = String(body.refresh_token || "").replace(/^rt-/, "");
      const u = (await pool.query("select * from auth.users where id::text = $1", [id])).rows[0];
      return u ? send(res, 200, session(u)) : send(res, 400, { error: "invalid_grant" });
    }
  }
  if (p === "/settings") return send(res, 200, { mailer_autoconfirm: true, external: { email: true } });
  if (p === "/logout") return send(res, 204);
  if (p === "/admin/users" && req.method === "POST") {
    if (w?.role !== "service_role") return send(res, 403, { msg: "not admin" });
    const u = (await pool.query("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning *", [body.email, JSON.stringify(body.user_metadata ?? {})])).rows[0];
    await pool.query("insert into auth.passwords values ($1, $2)", [u.id, body.password]);
    return send(res, 200, userJson(u));
  }
  return send(res, 404, { msg: `harness: ${req.method} ${p} not implemented` });
}

// ---------------------------------------------------------------- Storage
const fileOf = (bucket, name) => { const p = path.resolve(DATA, "objects", bucket, name); if (!p.startsWith(path.resolve(DATA, "objects"))) throw httpErr(400, "400", "bad path"); return p; };
const sErr = (res, code, message) => send(res, code, { statusCode: String(code), error: message, message });

async function bucketRules(bucket) {
  return (await pool.query("select file_size_limit, allowed_mime_types from storage.buckets where id = $1", [bucket])).rows[0];
}
function checkRules(rules, mime, size) {
  if (!rules) return "Bucket not found";
  if (rules.allowed_mime_types && !rules.allowed_mime_types.includes(mime)) return `mime type ${mime} is not supported`;
  if (rules.file_size_limit && size > Number(rules.file_size_limit)) return "The object exceeded the maximum allowed size";
  return null;
}
/** Is this principal allowed to INSERT this object? Uses the real RLS policy by attempting the insert and rolling back. */
async function canInsert(w, bucket, name) {
  if (w.role === "service_role") return true;
  try { await asRole(w, async (c) => { await c.query("insert into storage.objects (bucket_id, name) values ($1, $2)", [bucket, name]); throw Object.assign(new Error("rollback"), { ok: true }); }); }
  catch (e) { return e.ok === true; }
}
const canRead = (w, bucket, name) => asRole(w, async (c) => (await c.query("select 1 from storage.objects where bucket_id=$1 and name=$2", [bucket, name])).rowCount > 0);
const record = (bucket, name, size, mime) => pool.query(
  "insert into storage.objects (bucket_id, name, metadata) values ($1,$2,$3) on conflict (bucket_id, name) do update set metadata = excluded.metadata", [bucket, name, JSON.stringify({ size, mimetype: mime })]);

async function storage(req, res, url, w) {
  const rest = decodeURIComponent(url.pathname.replace(/^\/storage\/v1\//, ""));
  // signed download (token carries authorisation)
  let m = /^object\/sign\/([^/]+)\/(.+)$/.exec(rest);
  if (m && req.method === "GET") {
    const claims = verify(url.searchParams.get("token"), SECRET);
    if (!claims || claims.url !== `${m[1]}/${m[2]}`) return sErr(res, 400, "Invalid token");
    const f = fileOf(m[1], m[2]); if (!fs.existsSync(f)) return sErr(res, 404, "Object not found");
    const size = fs.statSync(f).size, r = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
    const h = { ...CORS, "Accept-Ranges": "bytes", "Content-Type": (await pool.query("select metadata->>'mimetype' m from storage.objects where bucket_id=$1 and name=$2", [m[1], m[2]])).rows[0]?.m || "application/octet-stream" };
    if (url.searchParams.get("download")) h["Content-Disposition"] = `attachment; filename="${url.searchParams.get("download")}"`;
    if (r) { const s = r[1] ? +r[1] : 0, e = r[2] ? Math.min(+r[2], size - 1) : size - 1; res.writeHead(206, { ...h, "Content-Range": `bytes ${s}-${e}/${size}`, "Content-Length": e - s + 1 }); return fs.createReadStream(f, { start: s, end: e }).pipe(res); }
    res.writeHead(200, { ...h, "Content-Length": size }); return fs.createReadStream(f).pipe(res);
  }
  if (!w) return sErr(res, 401, "Invalid API key");
  // create signed URL(s)
  if ((m = /^object\/sign\/([^/]+)\/(.+)$/.exec(rest)) && req.method === "POST") {
    const b = JSON.parse((await readBody(req)).toString() || "{}");
    if (!(await canRead(w, m[1], m[2]))) return sErr(res, 404, "Object not found");
    const t = sign({ url: `${m[1]}/${m[2]}`, exp: Math.floor(Date.now() / 1000) + (b.expiresIn || 60) }, SECRET);
    return send(res, 200, { signedURL: `/object/sign/${m[1]}/${m[2]}?token=${t}` });
  }
  if ((m = /^object\/sign\/([^/]+)$/.exec(rest)) && req.method === "POST") {
    const b = JSON.parse((await readBody(req)).toString() || "{}");
    const out = [];
    for (const p of b.paths) {
      if (!(await canRead(w, m[1], p))) { out.push({ error: "Either the object does not exist or you do not have access to it", path: p, signedURL: null }); continue; }
      out.push({ error: null, path: p, signedURL: `/object/sign/${m[1]}/${p}?token=${sign({ url: `${m[1]}/${p}`, exp: Math.floor(Date.now() / 1000) + (b.expiresIn || 60) }, SECRET)}` });
    }
    return send(res, 200, out);
  }
  // bucket info
  if ((m = /^bucket\/([^/]+)$/.exec(rest)) && req.method === "GET") {
    const b = (await pool.query("select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = $1", [m[1]])).rows[0];
    return b ? send(res, 200, b) : sErr(res, 404, "Bucket not found");
  }
  // list
  if ((m = /^object\/list\/([^/]+)$/.exec(rest)) && req.method === "POST") {
    const b = JSON.parse((await readBody(req)).toString() || "{}"); const prefix = b.prefix ? b.prefix.replace(/\/?$/, "/") : "";
    const rows = await asRole(w, async (c) => (await c.query("select name, metadata, created_at from storage.objects where bucket_id=$1 and name like $2", [m[1], prefix.replace(/[%_]/g, "\\$&") + "%"])).rows);
    const seen = new Map();
    for (const r of rows) { const rel = r.name.slice(prefix.length); const first = rel.split("/")[0]; if (!seen.has(first)) seen.set(first, rel.includes("/") ? { name: first, id: null, metadata: null } : { name: first, id: r.name, metadata: r.metadata, created_at: r.created_at }); }
    return send(res, 200, [...seen.values()].slice(b.offset || 0, (b.offset || 0) + (b.limit || 100)));
  }
  // upload / replace
  if ((m = /^object\/([^/]+)\/(.+)$/.exec(rest)) && (req.method === "POST" || req.method === "PUT")) {
    const [, bucket, name] = m; const upsert = req.headers["x-upsert"] === "true";
    if (!(await canInsert(w, bucket, name))) return sErr(res, 403, "new row violates row-level security policy");
    let buf = await readBody(req), mime = req.headers["content-type"] || "application/octet-stream";
    if (/multipart\/form-data/.test(mime)) { const fd = await new Response(buf, { headers: { "content-type": mime } }).formData(); const f = [...fd.values()].find((v) => typeof v !== "string"); mime = f.type; buf = Buffer.from(await f.arrayBuffer()); }
    const bad = checkRules(await bucketRules(bucket), mime, buf.length); if (bad) return sErr(res, 415, bad);
    const f = fileOf(bucket, name);
    if (!upsert && fs.existsSync(f)) return sErr(res, 409, "The resource already exists");
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf); await record(bucket, name, buf.length, mime);
    return send(res, 200, { Id: `${bucket}/${name}`, Key: `${bucket}/${name}` });
  }
  // delete
  if ((m = /^object\/([^/]+)$/.exec(rest)) && req.method === "DELETE") {
    const b = JSON.parse((await readBody(req)).toString() || "{}"); const gone = [];
    for (const p of b.prefixes ?? []) {
      const ok = w.role === "service_role" || (await asRole(w, async (c) => (await c.query("delete from storage.objects where bucket_id=$1 and name=$2 returning name", [m[1], p])).rowCount > 0));
      if (!ok) continue;
      await pool.query("delete from storage.objects where bucket_id=$1 and name=$2", [m[1], p]); fs.rmSync(fileOf(m[1], p), { force: true }); gone.push({ name: p, bucket_id: m[1] });
    }
    return send(res, 200, gone);
  }
  return sErr(res, 404, `harness: ${req.method} ${rest} not implemented`);
}

// tus (resumable uploads), the same protocol Supabase Storage exposes at /storage/v1/upload/resumable
const tusStore = new FileStore({ directory: path.join(DATA, "tus") });
const reqLog = []; // tests inspect this to prove resume/retry behaviour
const tus = new TusServer({
  path: "/storage/v1/upload/resumable", datastore: tusStore, locker: new MemoryLocker(), respectForwardedHeaders: true,
  allowedHeaders: ["authorization", "apikey", "x-upsert", "x-signature", "cache-control"], allowedOrigins: ["*"],
  onIncomingRequest: async (req) => {
    const w = who({ headers: Object.fromEntries(req.headers) });
    reqLog.push({ method: req.method, auth: (req.headers.get("authorization") || "").slice(-12), t: Date.now() });
    if (!w) throw { status_code: 401, body: "Invalid token" };
  },
  onUploadCreate: async (req, upload) => {
    const w = who({ headers: Object.fromEntries(req.headers) });
    const { bucketName, objectName, contentType } = upload.metadata ?? {};
    if (!bucketName || !objectName) throw { status_code: 400, body: "missing bucketName/objectName" };
    if (!(await canInsert(w, bucketName, objectName))) throw { status_code: 403, body: "new row violates row-level security policy" };
    const bad = checkRules(await bucketRules(bucketName), contentType, upload.size ?? 0); if (bad) throw { status_code: 415, body: bad };
    if (req.headers.get("x-upsert") !== "true" && fs.existsSync(fileOf(bucketName, objectName))) throw { status_code: 409, body: "The resource already exists" };
    return { metadata: upload.metadata };
  },
  onUploadFinish: async (_req, upload) => {
    const { bucketName, objectName, contentType } = upload.metadata;
    const dest = fileOf(bucketName, objectName); fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(DATA, "tus", upload.id), dest); await record(bucketName, objectName, upload.size, contentType);
    return {};
  },
});

http.createServer(async (req, res) => {
  const url = new URL(req.url, BASE);
  if (req.method === "OPTIONS" && !url.pathname.startsWith("/storage/v1/upload/resumable")) { res.writeHead(204, CORS); return res.end(); }
  try {
    if (url.pathname === "/__harness/health") return send(res, 200, { ok: true });
    if (url.pathname === "/__harness/tus-log") return send(res, 200, reqLog);
    if (url.pathname === "/__harness/keys") return send(res, 200, keys);
    if (url.pathname.startsWith("/storage/v1/upload/resumable")) return await tus.handle(req, res);
    const w = who(req);
    if (url.pathname.startsWith("/rest/v1/")) return await rest(req, res, url, w);
    if (url.pathname.startsWith("/auth/v1/")) return await auth(req, res, url, w);
    if (url.pathname.startsWith("/storage/v1/")) return await storage(req, res, url, w);
    send(res, 404, { message: "not found" });
  } catch (e) { console.error("harness error:", e); if (!res.headersSent) send(res, 500, { message: String(e.message) }); }
}).listen(PORT, () => console.log(`fake-supabase on ${BASE}`));
