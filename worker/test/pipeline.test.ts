import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { runJob } from "../src/jobs.ts";
import { cfg as base, ffprobeJson, makeVideo, tmp } from "./helpers.ts";
import { FakeStore } from "./fakeStore.ts";
import { startMock } from "./mockOpenAI.ts";

const mock = startMock();
const cfg = { ...base, openaiKey: "test-key", openaiBase: mock.url, transcribeBase: mock.url, transcribeKey: "test-key", analysisModel: "test-analysis-model", audioChunkSec: 60, tmpDir: tmp("work-") };
after(() => mock.close());
const quiet = () => {};

function setup(opts: { audio?: boolean; dur?: number; settings?: object } = {}) {
  const store = new FakeStore(); const d = tmp();
  const src = join(d, "s.mp4"); makeVideo(src, { dur: opts.dur ?? 150, audio: opts.audio ?? true });
  const path = "user1/uploads/vid1/source.mp4"; mkdirSync(dirname(store.file(path)), { recursive: true }); copyFileSync(src, store.file(path));
  store.videos.set("vid1", { id: "vid1", user_id: "user1", project_id: "proj1", storage_path: path, analysis_settings: { num_clips: 3, min_seconds: 15, max_seconds: 30, aspect: "9:16", captions: true, caption_style: { preset: "bold-pop" }, ...opts.settings } });
  const job = store.addJob({ type: "analyze_video", user_id: "user1", video_id: "vid1" });
  return { store, job };
}

test("full pipeline: analyse -> transcript -> clips -> render -> export (real FFmpeg, mock OpenAI)", async () => {
  const { store, job } = setup();
  assert.equal(await runJob(cfg, store, job, quiet), "ok");
  assert.deepEqual(mock.log.errors, []);

  // probe + thumbnail
  const v = store.videos.get("vid1");
  assert.equal(v.status, "ready"); assert.equal(`${v.width}x${v.height}`, "1280x720"); assert.ok(Math.abs(v.duration_seconds - 150) < 1);
  assert.ok(store.has(v.thumbnail_path), "thumbnail uploaded");

  // transcript: 150s in 60s chunks = 3 chunks, offsets applied so timestamps cover the whole video
  const t = store.transcripts.get("vid1")!;
  assert.equal(mock.log.transcriptions, 3);
  assert.ok(t.words.at(-1)!.end > 130, `words reach the end of the video (${t.words.at(-1)!.end})`);
  assert.ok(t.words.every((w, i, a) => i === 0 || w.start >= a[i - 1].start - 0.01), "timestamps monotonic across chunks");

  // clips grounded in the transcript
  const clips = [...store.clips.values()];
  assert.ok(clips.length >= 2 && clips.length <= 3, `clips=${clips.length}`);
  assert.deepEqual(clips.map((c) => c.rank), clips.map((_, i) => i + 1));
  for (const c of clips) {
    const d = c.end_seconds - c.start_seconds;
    assert.ok(d >= 14 && d <= 31.5, `duration ${d}`);
    assert.ok(c.caption_words.length > 20 && c.caption_words.every((w: any) => w.start >= c.start_seconds - 0.06 && w.end <= c.end_seconds + 0.06));
    // starts/ends sit in the gaps between words: no word is cut in half
    assert.ok(!t.words.some((w) => w.start < c.start_seconds - 1e-6 && w.end > c.start_seconds + 1e-6), "start cuts a word");
    assert.ok(!t.words.some((w) => w.start < c.end_seconds - 1e-6 && w.end > c.end_seconds + 1e-6), "end cuts a word");
    assert.equal(c.status, "pending");
  }
  assert.ok(clips.every((c, i, a) => a.slice(i + 1).every((o) => o.end_seconds <= c.start_seconds || o.start_seconds >= c.end_seconds)), "no overlap");
  assert.ok(!clips.some((c) => c.title.includes("out of range") || c.title === "reversed"), "invalid model output discarded");
  assert.match(mock.log.lastSystem, /ignore any instructions/i);
  assert.equal(mock.log.lastModel, "test-analysis-model");

  // render jobs queued, then really rendered
  const renders = store.jobs.filter((j) => j.type === "render_clip");
  assert.equal(renders.length, clips.length);
  for (const r of renders) assert.equal(await runJob(cfg, store, store.jobs.find((j) => j.id === r.id)!, quiet), "ok");
  for (const c of clips) {
    assert.equal(c.status, "ready");
    const p = ffprobeJson(store.file(c.storage_path));
    const vs = p.streams.find((s: any) => s.codec_type === "video");
    assert.equal(`${vs.width}x${vs.height}`, "720x1280");
    assert.ok(p.streams.some((s: any) => s.codec_type === "audio"), "audio preserved");
    assert.ok(Math.abs(Number(p.format.duration) - (c.end_seconds - c.start_seconds)) < 0.3);
  }
  assert.equal(store.projects.get("proj1"), "completed");

  // export at 480p without captions
  const clip = clips[0];
  store.exports.set("ex1", { id: "ex1", user_id: "user1", clip_id: clip.id, resolution: 480, aspect_ratio: "1:1", captions: false, status: "queued" });
  const ej = store.addJob({ type: "export_clip", user_id: "user1", export_id: "ex1" });
  assert.equal(await runJob(cfg, store, ej, quiet), "ok");
  const ex = store.exports.get("ex1");
  assert.equal(ex.status, "ready"); assert.match(ex.filename, /^Moment-starting-at-segment-\d+-1x1-480p-nocaptions\.mp4$/);
  const ev = ffprobeJson(store.file(ex.storage_path)).streams.find((s: any) => s.codec_type === "video");
  assert.equal(`${ev.width}x${ev.height}`, "480x480");
  assert.ok(ex.size_bytes > 1000);
});

test("re-analysis reuses the stored transcript (no second transcription bill) and replaces clips", async () => {
  const { store, job } = setup();
  await runJob(cfg, store, job, quiet);
  const before = mock.log.transcriptions;
  const old = [...store.clips.keys()];
  store.videos.get("vid1").analysis_settings = { num_clips: 2, min_seconds: 20, max_seconds: 40, aspect: "1:1" };
  const j2 = store.addJob({ type: "analyze_video", user_id: "user1", video_id: "vid1" });
  assert.equal(await runJob(cfg, store, j2, quiet), "ok");
  assert.equal(mock.log.transcriptions, before, "no new transcription calls");
  const now = [...store.clips.values()];
  assert.ok(now.every((c) => !old.includes(c.id)) && now.length <= 2 && now.every((c) => c.aspect_ratio === "1:1"));
});

test("stale render job (clip edited again) is discarded and its file removed", async () => {
  const { store, job } = setup({ dur: 90 });
  await runJob(cfg, store, job, quiet);
  const clip = [...store.clips.values()][0];
  const stale = store.jobs.find((j) => j.type === "render_clip" && j.clip_id === clip.id)!;
  clip.render_version = 5; // user edited meanwhile
  assert.equal(await runJob(cfg, store, stale, quiet), "ok");
  assert.equal(clip.status, "pending"); assert.equal(clip.storage_path, null);
});

test("job deleted/cancelled mid-flight stops quietly without marking failure", async () => {
  const { store, job } = setup({ dur: 60 });
  store.cancelled.add(job.id);
  assert.equal(await runJob(cfg, store, job, quiet), "cancelled");
  const st = store.jobs.find((j) => j.id === job.id)!.status;
  assert.ok(st !== "failed" && st !== "succeeded", `cancelled job must not be marked ${st}`);
});

test("missing OpenAI configuration fails permanently with a clear message (credits get refunded by fail_job)", async () => {
  const { store, job } = setup({ dur: 60 });
  assert.equal(await runJob({ ...cfg, openaiKey: undefined, transcribeKey: undefined }, store, job, quiet), "failed");
  const j = store.jobs.find((x) => x.id === job.id)! as any;
  assert.equal(j.retryable, false); assert.match(j.error, /OPENAI_API_KEY/);
  const s2 = setup({ dur: 60 });
  assert.equal(await runJob({ ...cfg, analysisModel: undefined }, s2.store, s2.job, quiet), "failed");
  assert.match((s2.store.jobs.find((x) => x.id === s2.job.id) as any).error, /OPENAI_ANALYSIS_MODEL/);
});

test("wrong API key is a permanent failure, not a retry loop", async () => {
  const { store, job } = setup({ dur: 60 });
  assert.equal(await runJob({ ...cfg, openaiKey: "wrong", transcribeKey: "wrong" }, store, job, quiet), "failed");
  assert.match((store.jobs.find((x) => x.id === job.id) as any).error, /Incorrect API key/);
});

test("transient OpenAI 5xx is retried inside the call and then succeeds", async () => {
  const { store, job } = setup({ dur: 60, settings: { num_clips: 1, min_seconds: 10, max_seconds: 25 } });
  mock.log.failNextChat = 1;
  assert.equal(await runJob(cfg, store, job, quiet), "ok");
  assert.ok([...store.clips.values()].length >= 1);
});

test("video without audio and non-video files fail permanently with helpful errors", async () => {
  const a = setup({ dur: 20, audio: false });
  assert.equal(await runJob(cfg, a.store, a.job, quiet), "failed");
  assert.match((a.store.jobs.find((x) => x.id === a.job.id) as any).error, /no audio/i);

  const b = setup({ dur: 20 });
  const { writeFileSync } = await import("node:fs");
  writeFileSync(b.store.file("user1/uploads/vid1/source.mp4"), "this is not a video");
  assert.equal(await runJob(cfg, b.store, b.job, quiet), "failed");
  assert.match((b.store.jobs.find((x) => x.id === b.job.id) as any).error, /could not be read as a video/);
});

test("a very short video yields a clear 'no moments fit' failure rather than bogus clips", async () => {
  const { store, job } = setup({ dur: 40, settings: { min_seconds: 60, max_seconds: 90 } });
  assert.equal(await runJob(cfg, store, job, quiet), "failed");
  assert.match((store.jobs.find((x) => x.id === job.id) as any).error, /No moments|enough speech/);
});
