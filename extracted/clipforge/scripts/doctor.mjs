#!/usr/bin/env node
// ClipForge doctor: checks every external dependency with REAL requests and tells you what is wrong.
//   node --env-file=.env.local scripts/doctor.mjs            (web app variables)
//   node --env-file=worker/.env scripts/doctor.mjs --worker (worker variables)
// Exit code 0 = every check passed. Nothing here writes data except one harmless RPC read.
import { spawnSync } from "node:child_process";

const worker = process.argv.includes("--worker");
const env = process.env;
let bad = 0, warn = 0;
const line = (s, m, extra = "") => { console.log(`${s} ${m}${extra ? "\n     " + extra : ""}`); if (s === "FAIL") bad++; if (s === "WARN") warn++; };
const need = (k, why) => env[k] ? (line("PASS", `${k} is set`), true) : (line("FAIL", `${k} is missing`, why), false);
const j = async (url, init) => { try { const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) }); return { r, body: await r.json().catch(() => null) }; } catch (e) { return { err: String(e.cause?.code ?? e.message) }; } };

console.log(`ClipForge doctor (${worker ? "worker" : "web app"} configuration)\n`);
const url = (worker ? env.SUPABASE_URL : env.NEXT_PUBLIC_SUPABASE_URL)?.replace(/\/$/, "");
const service = env.SUPABASE_SERVICE_ROLE_KEY, anon = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

// ---- Supabase
if (need(worker ? "SUPABASE_URL" : "NEXT_PUBLIC_SUPABASE_URL", "Supabase > Project Settings > API > Project URL") && need("SUPABASE_SERVICE_ROLE_KEY", "Supabase > Project Settings > API > service_role (server only)")) {
  if (!worker) need("NEXT_PUBLIC_SUPABASE_ANON_KEY", "Supabase > Project Settings > API > anon public key");
  const h = { apikey: service, Authorization: `Bearer ${service}` };
  const a = await j(`${url}/auth/v1/settings`, { headers: { apikey: anon ?? service } });
  if (a.err || !a.r.ok) line("FAIL", "Supabase Auth is not reachable", a.err ?? `HTTP ${a.r.status}. Check the URL.`);
  else {
    line("PASS", "Supabase Auth reachable");
    if (a.body?.mailer_autoconfirm === false) line("WARN", "Email confirmation is ON", "Users must click the emailed link before logging in. Fine for production; for quick tests turn it off in Auth > Providers > Email.");
  }
  for (const t of ["profiles", "projects", "uploaded_videos", "generated_clips", "processing_jobs", "transcripts", "exports", "credit_balances"]) {
    const r = await j(`${url}/rest/v1/${t}?select=*&limit=1`, { headers: h });
    if (r.err) { line("FAIL", `Database table ${t}`, r.err); break; }
    r.r.ok ? line("PASS", `table ${t} exists and service key can read it`) : line("FAIL", `table ${t}`, `HTTP ${r.r.status}: ${r.body?.message ?? ""}. Run the SQL migrations 0001, 0002, 0003 in order (supabase/migrations).`);
  }
  const ac = await j(`${url}/rest/v1/rpc/active_job_count`, { method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: JSON.stringify({ p_user: "00000000-0000-0000-0000-000000000000" }) });
  line(ac.r?.ok ? "PASS" : "FAIL", "function active_job_count", ac.r?.ok ? "" : "Migration 0003_hardening.sql has not been applied.");
  const rj = await j(`${url}/rest/v1/rpc/expire_stuck_jobs`, { method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: "{}" });
  line(rj.r?.ok ? "PASS" : "FAIL", "queue functions (expire_stuck_jobs) callable by the service role", rj.r?.ok ? "" : `HTTP ${rj.r?.status} ${rj.body?.message ?? ""}. Apply migration 0003_hardening.sql.`);
  const b = await j(`${url}/storage/v1/bucket/videos`, { headers: h });
  if (!b.r?.ok) line("FAIL", "Storage bucket 'videos'", "Missing. It is created by migration 0001; re-run it.");
  else {
    line(b.body.public ? "FAIL" : "PASS", b.body.public ? "bucket 'videos' is PUBLIC" : "bucket 'videos' is private", b.body.public ? "Make it private: user videos must only be reachable through signed URLs." : "");
    const mb = b.body.file_size_limit ? Math.round(b.body.file_size_limit / 1048576) : null;
    line(mb ? "PASS" : "WARN", `bucket upload limit: ${mb ? mb + " MB" : "not set"}`, "Your Supabase PLAN also caps single-file size (Free = 50 MB!). Raise it in Storage > Settings or uploads of large videos will fail.");
  }
  const t = await fetch(`${url}/storage/v1/upload/resumable`, { method: "OPTIONS" }).catch(() => null);
  line(t && t.status < 500 ? "PASS" : "FAIL", "resumable (TUS) upload endpoint reachable", t ? "" : "Browser uploads will fail.");
}

// ---- AI provider(s)
const base = (env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
if (worker) {
  if (need("OPENAI_API_KEY", "https://platform.openai.com/api-keys")) {
    const m = await j(`${base}/models`, { headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` } });
    if (m.err) line("FAIL", "OpenAI not reachable", m.err);
    else if (m.r.status === 401) line("FAIL", "OpenAI rejected the key", "Wrong or revoked key.");
    else if (!m.r.ok) line("WARN", `could not list models (HTTP ${m.r.status})`, "Proxy/compatible server? Test with a real job instead.");
    else {
      line("PASS", "OpenAI key accepted");
      const ids = new Set((m.body?.data ?? []).map((x) => x.id));
      const am = env.OPENAI_ANALYSIS_MODEL;
      if (!am) line("FAIL", "OPENAI_ANALYSIS_MODEL is not set", "Pick a current chat model from https://platform.openai.com/docs/models that supports Structured Outputs.");
      else line(ids.has(am) ? "PASS" : "FAIL", `analysis model '${am}' ${ids.has(am) ? "is available to this key" : "is NOT available to this key"}`);
    }
  }
  const tm = env.TRANSCRIBE_MODEL || env.OPENAI_TRANSCRIBE_MODEL || "whisper-1";
  const tb = (env.TRANSCRIBE_BASE_URL || base).replace(/\/$/, "");
  line("PASS", `transcription: ${tm} via ${tb}`);
  if (tm === "whisper-1" && tb.includes("api.openai.com")) line("WARN", "whisper-1 is scheduled to shut down on 2027-02-26", "Set TRANSCRIBE_BASE_URL / TRANSCRIBE_API_KEY / TRANSCRIBE_MODEL to a provider that returns WORD timestamps (e.g. Groq whisper-large-v3-turbo or a self-hosted faster-whisper server). See SETUP.md.");
  line("WARN", "transcription quality/timestamps are NOT checked by this script", "Run one real video through the app and open a clip: captions should match the speech. Use --audio <file> below to test the provider directly.");
  const ai = process.argv.indexOf("--audio");
  if (ai > 0) {
    const { readFileSync } = await import("node:fs");
    const f = new FormData(); f.append("file", new Blob([readFileSync(process.argv[ai + 1])]), "a.mp3"); f.append("model", tm); f.append("response_format", "verbose_json"); f.append("timestamp_granularities[]", "word");
    const r = await j(`${tb}/audio/transcriptions`, { method: "POST", headers: { Authorization: `Bearer ${env.TRANSCRIBE_API_KEY || env.OPENAI_API_KEY}` }, body: f });
    if (r.err || !r.r.ok) line("FAIL", "live transcription call failed", r.err ?? JSON.stringify(r.body).slice(0, 300));
    else line(r.body?.words?.length ? "PASS" : "FAIL", `live transcription returned ${r.body?.words?.length ?? 0} word timestamps`, r.body?.words?.length ? `first words: ${r.body.words.slice(0, 5).map((w) => `${w.word}@${w.start}`).join(" ")}` : "This model/provider returns no word timestamps: captions would be approximate or the job fails.");
  }
  // ---- FFmpeg
  for (const bin of [env.FFMPEG_PATH || "ffmpeg", env.FFPROBE_PATH || "ffprobe"]) { const r = spawnSync(bin, ["-version"], { encoding: "utf8" }); line(r.status === 0 ? "PASS" : "FAIL", `${bin} ${r.status === 0 ? r.stdout.split("\n")[0] : "not found"}`); }
  const f = spawnSync(env.FFMPEG_PATH || "ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout ?? "";
  line(/\bass\b/.test(f) ? "PASS" : "FAIL", "ffmpeg has the 'ass' filter (libass), required for burned-in captions");
  const fl = spawnSync("fc-list", [], { encoding: "utf8" }).stdout ?? "";
  const missing = ["Montserrat", "Inter", "Roboto", "Open Sans", "Poppins"].filter((n) => !new RegExp(n, "i").test(fl));
  line(missing.length ? "WARN" : "PASS", missing.length ? `caption fonts missing on this host: ${missing.join(", ")}` : "all caption fonts installed", missing.length ? "Captions fall back to a default font. Install them (see worker/Dockerfile) or set CAPTION_FONTS_DIR." : "");
} else {
  if (!env.NEXT_PUBLIC_SITE_URL) line("WARN", "NEXT_PUBLIC_SITE_URL is not set", "Used for auth email links; set it to your deployed URL.");
  line("WARN", "The web app does NOT run the AI: OPENAI_* and FFmpeg are checked with --worker against the worker's env file");
}
console.log(`\n${bad ? `${bad} problem(s) to fix` : "No blocking problems found"}${warn ? `, ${warn} warning(s)` : ""}.`);
process.exit(bad ? 1 : 0);
