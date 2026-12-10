// End-to-end: REAL worker processes (tsx src/index.ts) + real ffmpeg + real Postgres (migrations+RLS) +
// harness Supabase API/Storage + mock OpenAI. Proves restart/crash recovery of the actual worker binary.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { readFileSync, mkdirSync } from "node:fs";
import { startMock } from "../worker/test/mockOpenAI.ts";
import { makeVideo, tmp, ffprobeJson } from "../worker/test/helpers.ts";
import { join } from "node:path";

const U = "http://127.0.0.1:54321";
const keys = await (await fetch(U + "/__harness/keys")).json();
const svc = createClient(U, keys.service, { auth: { persistSession: false } });
const mock = startMock({ transcribeDelayMs: 6000 });
const dir = tmp("e2e-"); const src = join(dir, "src.mp4"); makeVideo(src, { w: 640, h: 360, dur: 100 });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const procs: ChildProcess[] = [];
after(() => { procs.forEach((p) => p.kill("SIGKILL")); mock.close(); });

function startWorker(id: string, extra: Record<string, string> = {}) {
  const p = spawn("node", ["--import", "tsx", "src/index.ts"], { cwd: "/home/claude/clipforge/worker", stdio: ["ignore", "pipe", "pipe"], env: {
    ...process.env, SUPABASE_URL: U, SUPABASE_SERVICE_ROLE_KEY: keys.service, OPENAI_API_KEY: "test-key", OPENAI_BASE_URL: mock.url, OPENAI_ANALYSIS_MODEL: "m",
    WORKER_ID: id, WORKER_POLL_MS: "300", WORKER_TMP_DIR: join(dir, "wk-" + id), ...extra } });
  let out = ""; p.stdout!.on("data", (d) => (out += d)); p.stderr!.on("data", (d) => (out += d));
  procs.push(p); return { p, out: () => out };
}
async function waitFor<T>(what: string, fn: () => Promise<T | null | false>, ms = 60000): Promise<T> {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await fn(); if (v) return v as T; await sleep(300); }
  throw new Error("timeout waiting for " + what);
}

async function seed(tag: string) {
  const { data } = await svc.auth.admin.createUser({ email: `${tag}${Date.now()}@x.test`, password: "pw-123456", email_confirm: true } as any);
  const uid = data.user!.id;
  const { data: proj } = await svc.from("projects").insert({ user_id: uid, kind: "auto_clipper", title: tag, status: "processing" }).select().single();
  const vid = crypto.randomUUID(), path = `${uid}/uploads/${vid}/source.mp4`;
  const up = await svc.storage.from("videos").upload(path, readFileSync(src), { contentType: "video/mp4" }); assert.ok(!up.error, String(up.error?.message));
  const settings = { num_clips: 3, min_seconds: 20, max_seconds: 40, aspect: "9:16", captions: true, caption_style: {} };
  await svc.from("uploaded_videos").insert({ id: vid, user_id: uid, project_id: proj!.id, storage_path: path, original_name: "src.mp4", size_bytes: readFileSync(src).length, mime_type: "video/mp4", status: "processing", analysis_settings: settings });
  const sp = await svc.rpc("spend_credits", { p_user: uid, p_amount: 10, p_reason: "video_analysis", p_ref: vid }); assert.ok(!sp.error, String(sp.error?.message));
  const { data: job } = await svc.from("processing_jobs").insert({ user_id: uid, project_id: proj!.id, video_id: vid, type: "analyze_video", credits_charged: 10 }).select().single();
  return { uid, vid, projectId: proj!.id, jobId: job!.id as string };
}
const jobRow = async (id: string) => (await svc.from("processing_jobs").select("*").eq("id", id).single()).data!;

async function assertFullyProcessed(s: Awaited<ReturnType<typeof seed>>) {
  await waitFor("video ready", async () => (await svc.from("uploaded_videos").select("status").eq("id", s.vid).single()).data?.status === "ready", 120000);
  const clips = await waitFor("all clips rendered", async () => { const c = (await svc.from("generated_clips").select("*").eq("source_video_id", s.vid)).data ?? []; return c.length && c.every((x) => x.status === "ready") ? c : null; }, 120000);
  assert.ok(clips.length >= 1, "clips created");
  for (const c of clips) {
    const { data: signed } = await svc.storage.from("videos").createSignedUrl(c.storage_path, 60);
    const f = join(dir, c.id + ".mp4"); execFileSync("curl", ["-s", "-o", f, signed!.signedUrl]);
    const j = ffprobeJson(f); const v = j.streams.find((x: any) => x.codec_type === "video");
    assert.equal(`${v.width}x${v.height}`, "720x1280", "9:16 output");
    assert.ok(Math.abs(Number(j.format.duration) - (c.end_seconds - c.start_seconds)) < 0.6, `duration ${j.format.duration} vs ${c.end_seconds - c.start_seconds}`);
    assert.ok(j.streams.some((x: any) => x.codec_type === "audio"), "audio kept");
  }
  const tx = (await svc.from("credit_transactions").select("reason").eq("user_id", s.uid)).data!.map((t) => t.reason);
  assert.ok(!tx.includes("refund_failed_job"), "no spurious refund");
  return clips;
}

test("graceful restart (SIGTERM): running job is handed back at once, no attempt lost, new worker finishes it", async () => {
  const s = await seed("term");
  const w1 = startWorker("w-term-1", { WORKER_SHUTDOWN_GRACE_MS: "300" });
  await waitFor("job running on w1", async () => (await jobRow(s.jobId)).status === "running" && (await jobRow(s.jobId)).locked_by === "w-term-1");
  w1.p.kill("SIGTERM");
  await waitFor("w1 exit", async () => w1.p.exitCode !== null);
  const j = await jobRow(s.jobId);
  assert.equal(j.status, "queued", "released immediately, not left 'running'");
  assert.equal(j.attempts, 0, "attempt not consumed");
  assert.match(w1.out(), /releasing job/);
  const w2 = startWorker("w-term-2");
  await assertFullyProcessed(s);
  const fin = await jobRow(s.jobId);
  console.log("W2 LOG:", w2.out().split("\n").filter((l) => /job|fail|retry/i.test(l)).join(" | "), "attempts", fin.attempts, "err", fin.error);
  w2.p.kill("SIGKILL");
  assert.equal(fin.attempts, 1);
});

test("hard crash (SIGKILL, e.g. OOM/power loss): job is recovered after the heartbeat timeout and completes", async () => {
  const s = await seed("kill");
  const w1 = startWorker("w-kill-1", { WORKER_STALE_SECONDS: "45" });
  await waitFor("job running on w1", async () => (await jobRow(s.jobId)).locked_by === "w-kill-1");
  w1.p.kill("SIGKILL"); await sleep(1500);
  assert.equal((await jobRow(s.jobId)).status, "running", "a crashed worker leaves the job 'running' until the timeout");
  const w2 = startWorker("w-kill-2", { WORKER_STALE_SECONDS: "45" });
  await assertFullyProcessed(s);                       // takes > 45 s: it had to wait for stale detection
  const j = await jobRow(s.jobId);
  assert.equal(j.attempts, 2, "second attempt recorded");
  assert.ok(w2.out().includes("done"), "second worker completed it");
  w2.p.kill("SIGKILL");
});
