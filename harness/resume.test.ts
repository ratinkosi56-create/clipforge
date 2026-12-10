import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { FileUrlStorage } from "tus-js-client";
import { randomBytes, createHash } from "node:crypto";
import fs from "node:fs";
import { startResumableUpload } from "../src/lib/uploader.ts";

const U = "http://127.0.0.1:54321";
const keys = await (await fetch(U + "/__harness/keys")).json();
const email = `u${Date.now()}@x.test`;
const sb = createClient(U, keys.anon, { auth: { persistSession: false } });
const { data } = await sb.auth.signUp({ email, password: "pw-123456" });
const uid = data.user!.id;
let tokenCalls = 0;
const getToken = async () => { tokenCalls++; return (await sb.auth.getSession()).data.session!.access_token; };
const log = async () => (await (await fetch(U + "/__harness/tus-log")).json()) as { method: string; t: number }[];
const mk = (n: number) => randomBytes(n);
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const storeFile = `/tmp/cf-tus-urls-${process.pid}.json`;
const common = (buf: Buffer, name: string) => ({
  endpoint: `${U}/storage/v1/upload/resumable`, anonKey: keys.anon, getToken, file: buf,
  target: { objectPath: `${uid}/uploads/${name}/source.mp4`, contentType: "video/mp4" },
  urlStorage: new FileUrlStorage(storeFile), fingerprint: async () => `fp-${name}`, retryDelays: [0, 200, 400],
});
const stored = async (name: string) => { const r = await sb.storage.from("videos").createSignedUrl(`${uid}/uploads/${name}/source.mp4`, 60); return r.data ? Buffer.from(await (await fetch(r.data.signedUrl)).arrayBuffer()) : null; };

test("interrupted upload resumes from the server offset instead of restarting, and the bytes are identical", async () => {
  const buf = mk(15 * 1024 * 1024); // 3 chunks: 6 + 6 + 3 MB
  const before = (await log()).length;
  // run 1: abort after the first chunk lands
  await new Promise<void>((resolve, reject) => {
    startResumableUpload({ ...common(buf, "resume1"),
      onProgress: (sent) => { if (sent >= 6 * 1024 * 1024) handle.then((h) => h.abort()).then(() => resolve()); },
      onError: reject, onSuccess: () => reject(new Error("finished before abort")) }) .then((h) => (handle_ = h));
    var handle_: any; const handle = new Promise<any>((r) => { const t = setInterval(() => { if (handle_) { clearInterval(t); r(handle_); } }, 5); });
  });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await stored("resume1"), null, "object must not exist while the upload is incomplete");
  const mid = await log();
  const run1Patches = mid.slice(before).filter((x) => x.method === "PATCH").length;
  // run 2: brand-new uploader instance (as after a page reload) must resume
  await new Promise<void>((resolve, reject) => startResumableUpload({ ...common(buf, "resume1"), onError: reject, onSuccess: resolve }));
  const after = (await log()).slice(mid.length);
  assert.equal(after.filter((x) => x.method === "POST").length, 0, "must NOT create a new upload");
  assert.ok(after.some((x) => x.method === "HEAD"), "must ask the server for its offset");
  const run2Patches = after.filter((x) => x.method === "PATCH").length;
  const run1Posts = mid.slice(before).filter((x) => x.method === "POST").length;
  assert.equal(run1Posts, 1, "run 1 created exactly one upload (first chunk rides along with creation)");
  assert.ok(run2Patches >= 1, `run2 sent the remaining chunks (${run2Patches})`);
  assert.ok(run2Patches <= 2, `second run sent ${run2Patches} chunks, expected the remaining 2 at most`);
  const got = await stored("resume1");
  assert.ok(got && got.length === buf.length && sha(got) === sha(buf), "stored file is byte-identical");
});

test("token is requested fresh for every request (so a >1h upload never uses an expired token)", async () => {
  const buf = mk(13 * 1024 * 1024); const c0 = tokenCalls;
  await new Promise<void>((resolve, reject) => startResumableUpload({ ...common(buf, "tok"), onError: reject, onSuccess: resolve }));
  assert.ok(tokenCalls - c0 >= 3, `getToken called ${tokenCalls - c0} times`);
});

test("expired token mid-upload: 401 -> refreshed token -> upload still completes", async () => {
  const buf = mk(13 * 1024 * 1024); let n = 0;
  const expiring = async () => (++n === 2 ? "expired.token.value" : await getToken());
  await new Promise<void>((resolve, reject) => startResumableUpload({ ...common(buf, "exp"), getToken: expiring, onError: reject, onSuccess: resolve }));
  const got = await stored("exp"); assert.ok(got && sha(got) === sha(buf));
});

test("uploading into someone else's folder is refused and does not retry forever", async () => {
  const buf = mk(1024);
  const err = await new Promise<Error>((resolve) => startResumableUpload({ ...common(buf, "x"), target: { objectPath: `00000000-0000-0000-0000-000000000000/uploads/x/source.mp4`, contentType: "video/mp4" }, fingerprint: async () => "fp-evil", onError: resolve, onSuccess: () => resolve(new Error("UNEXPECTED SUCCESS")) }));
  assert.match(String(err.message), /403|row-level|violates/i);
});

test("disallowed mime type is rejected by the bucket rules", async () => {
  const err = await new Promise<Error>((resolve) => startResumableUpload({ ...common(mk(1024), "m"), target: { objectPath: `${uid}/uploads/m/source.exe`, contentType: "application/x-msdownload" }, fingerprint: async () => "fp-m", onError: resolve, onSuccess: () => resolve(new Error("UNEXPECTED SUCCESS")) }));
  assert.match(String(err.message), /415|not supported/i);
});
