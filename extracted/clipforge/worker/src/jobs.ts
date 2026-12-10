import { mkdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { ANALYSIS_SCHEMA, analysisPrompt, ensureSegments, makeWindows, perWindowCount, resolveCandidate, selectClips, transcriptForWindow, wordsBetween, type Candidate, type ResolvedClip } from "./analysis.ts";
import type { Config } from "./config.ts";
import { JobCancelled, PermanentError } from "./errors.ts";
import { extractAudioChunks, makeThumbnail, probe } from "./ffmpeg.ts";
import { chatJson, transcribeFile } from "./openai.ts";
import { renderClip } from "./render.ts";
import type { Store } from "./store.ts";
import type { AnalysisSettings, ClipRow, Job, NewClip, Resolution, Segment, Transcript, Word } from "./types.ts";

export type Ctx = {
  cfg: Config; store: Store; job: Job; signal: AbortSignal; workDir: string;
  /** Report progress (0-100) and a human-readable stage. Throws JobCancelled if the job was deleted/cancelled. */
  progress(pct: number, stage: string): Promise<void>;
};

const clamp = (n: unknown, lo: number, hi: number, d: number) => { const x = Number(n); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
const SOURCE_URL_TTL = 6 * 3600;

export function normaliseSettings(s: AnalysisSettings = {}) {
  const min = Math.round(clamp(s.min_seconds, 5, 170, 20));
  const max = Math.round(clamp(s.max_seconds, min + 5, 180, Math.max(min + 10, 60)));
  return {
    numClips: Math.round(clamp(s.num_clips, 1, 10, 5)), minSec: min, maxSec: max,
    aspect: (["9:16", "16:9", "1:1"].includes(s.aspect ?? "") ? s.aspect : "9:16") as "9:16" | "16:9" | "1:1",
    captions: s.captions !== false, captionStyle: s.caption_style ?? { preset: "classic" },
  };
}

/** upload -> probe -> thumbnail -> audio -> transcript -> AI moment selection -> clip rows -> render jobs */
export async function analyzeVideo(ctx: Ctx): Promise<void> {
  const { cfg, store, job } = ctx;
  const video = job.video_id ? await store.getVideo(job.video_id) : null;
  if (!video) throw new PermanentError("The video no longer exists.");
  const set = normaliseSettings(video.analysis_settings);

  await store.updateVideo(video.id, { status: "processing", error: null });
  if (video.project_id) await store.setProjectStatus(video.project_id, "processing");

  await ctx.progress(2, "Preparing video");
  const url = await store.signedUrl(video.storage_path, SOURCE_URL_TTL);
  const info = await probe(cfg, url);
  if (info.duration > cfg.maxVideoSeconds) throw new PermanentError(`Videos longer than ${Math.round(cfg.maxVideoSeconds / 3600)} hours are not supported.`);
  if (!info.hasAudio) throw new PermanentError("This video has no audio track, so there is nothing to transcribe.");
  await store.updateVideo(video.id, { duration_seconds: info.duration, width: info.width, height: info.height });

  await ctx.progress(5, "Creating thumbnail");
  const thumb = join(ctx.workDir, "thumb.jpg");
  await makeThumbnail(cfg, url, Math.min(info.duration * 0.1, 10), thumb);
  const thumbPath = `${video.user_id}/thumbs/${video.id}.jpg`;
  await store.upload(thumbPath, thumb, "image/jpeg");
  await store.updateVideo(video.id, { thumbnail_path: thumbPath });

  // Re-analysis (different clip count/length) reuses the transcript instead of paying for it again.
  let transcript = await store.getTranscript(video.id);
  if (!transcript) {
    await ctx.progress(8, "Extracting audio");
    const chunks = await extractAudioChunks(cfg, url, join(ctx.workDir, "audio"), {
      signal: ctx.signal, chunkSec: cfg.audioChunkSec, durationSec: info.duration, onProgress: (f) => void ctx.progress(8 + f * 14, "Extracting audio").catch(() => {}),
    });
    if (!chunks.length) throw new PermanentError("No audio could be extracted from this video.");

    const words: Word[] = []; const segments: Segment[] = []; let language: string | null = null; let text = "";
    for (const [i, c] of chunks.entries()) {
      await ctx.progress(22 + (i / chunks.length) * 38, `Transcribing (${i + 1}/${chunks.length})`);
      const t = await transcribeFile(cfg, c.path);
      language ??= t.language; text += (text ? " " : "") + t.text;
      for (const w of t.words) words.push({ word: w.word, start: w.start + c.offset, end: w.end + c.offset });
      for (const s of t.segments) segments.push({ start: s.start + c.offset, end: s.end + c.offset, text: s.text });
    }
    if (words.length < 15) throw new PermanentError("We could not detect enough speech in this video to find clips.");
    transcript = { language, duration: info.duration, text, words, segments: ensureSegments(segments, words) };
    await store.saveTranscript(video.id, video.user_id, transcript, cfg.transcribeModel);
  }

  const segs = ensureSegments(transcript.segments, transcript.words);
  const windows = makeWindows(segs);
  const perWindow = perWindowCount(set.numClips, windows.length);
  const resolved: ResolvedClip[] = [];
  for (const [i, w] of windows.entries()) {
    await ctx.progress(62 + (i / windows.length) * 24, `Finding the best moments (${i + 1}/${windows.length})`);
    const out = await chatJson<{ clips: Candidate[] }>(cfg, analysisPrompt({ minSec: set.minSec, maxSec: set.maxSec, count: perWindow }),
      transcriptForWindow(segs, w), "clip_candidates", ANALYSIS_SCHEMA);
    for (const c of out.clips ?? []) {
      const r = resolveCandidate(c, segs, transcript.words, info.duration, set.minSec, set.maxSec);
      if (r) resolved.push(r);
    }
  }

  const chosen = selectClips(resolved, set.numClips);
  if (!chosen.length) throw new PermanentError(`No moments were found that fit ${set.minSec}-${set.maxSec} seconds. Try a wider length range.`);

  await ctx.progress(90, "Saving clips");
  const rows: NewClip[] = chosen.map((c, i) => ({
    user_id: video.user_id, project_id: video.project_id!, source_video_id: video.id,
    start_seconds: c.start, end_seconds: c.end, title: c.title, hook_score: c.score, rank: i + 1, reason: c.reason, category: c.category,
    aspect_ratio: set.aspect, captions_enabled: set.captions, caption_style: set.captionStyle,
    caption_words: wordsBetween(transcript!.words, c.start, c.end), caption_offset_ms: 0, focus_x: null, status: "pending",
  }));
  const clips = await store.replaceClips(video, rows);
  for (const c of clips) await store.enqueue({ user_id: video.user_id, type: "render_clip", video_id: video.id, clip_id: c.id, priority: job.priority, payload: { version: c.render_version } });
  await store.updateVideo(video.id, { status: "ready", error: null });
}

const filenameSafe = (s: string) => s.normalize("NFKD").replace(/[^\p{L}\p{N} ._-]/gu, "").trim().replace(/\s+/g, "-").slice(0, 60) || "clip";

async function renderFor(ctx: Ctx, clip: ClipRow, opts: { resolution: Resolution; aspect: ClipRow["aspect_ratio"]; captions: boolean; out: string; from: number; to: number }) {
  const video = clip.source_video_id ? await ctx.store.getVideo(clip.source_video_id) : null;
  if (!video) throw new PermanentError("The source video no longer exists.");
  const url = await ctx.store.signedUrl(video.storage_path, 3600);
  return renderClip(ctx.cfg, {
    input: url, workDir: ctx.workDir, outPath: opts.out, start: clip.start_seconds, end: clip.end_seconds,
    aspect: opts.aspect, resolution: opts.resolution, focusX: clip.focus_x, signal: ctx.signal,
    captions: { enabled: opts.captions, style: clip.caption_style, words: clip.caption_words ?? [], offsetMs: clip.caption_offset_ms },
    onProgress: (f) => void ctx.progress(opts.from + f * (opts.to - opts.from), "Rendering").catch(() => {}),
  });
}

/** Preview render (720p) of one clip. Stale jobs (clip edited again meanwhile) are discarded. */
export async function renderClipJob(ctx: Ctx): Promise<void> {
  const { store, job } = ctx;
  const clip = job.clip_id ? await store.getClip(job.clip_id) : null;
  if (!clip) return;
  const version = Number(job.payload.version ?? clip.render_version);
  if (clip.render_version !== version) return; // superseded before it started

  await store.updateClip(clip.id, { status: "rendering", error: null });
  await ctx.progress(3, "Rendering");
  const out = join(ctx.workDir, "clip.mp4");
  await renderFor(ctx, clip, { resolution: 720, aspect: clip.aspect_ratio, captions: clip.captions_enabled, out, from: 3, to: 92 });

  const path = `${clip.user_id}/clips/${clip.id}/v${version}.mp4`;
  await ctx.progress(95, "Uploading");
  await store.upload(path, out, "video/mp4");

  const latest = await store.getClip(clip.id);
  if (!latest || latest.render_version !== version) { await store.remove([path]); return; } // edited again, or deleted
  await store.updateClip(clip.id, { status: "ready", storage_path: path, error: null });
  if (clip.storage_path && clip.storage_path !== path) await store.remove([clip.storage_path]);
  if (clip.project_id) await store.refreshProjectStatus(clip.project_id);
}

/** Download-quality render with the user's chosen resolution and captions on/off. */
export async function exportClipJob(ctx: Ctx): Promise<void> {
  const { store, job } = ctx;
  const ex = job.export_id ? await store.getExport(job.export_id) : null;
  if (!ex) return;
  const clip = await store.getClip(ex.clip_id);
  if (!clip) throw new PermanentError("The clip no longer exists.");

  await store.updateExport(ex.id, { status: "rendering", error: null });
  await ctx.progress(3, "Rendering export");
  const out = join(ctx.workDir, "export.mp4");
  await renderFor(ctx, clip, { resolution: ex.resolution, aspect: ex.aspect_ratio, captions: ex.captions, out, from: 3, to: 92 });

  const path = `${ex.user_id}/exports/${ex.id}.mp4`;
  await ctx.progress(95, "Uploading");
  await store.upload(path, out, "video/mp4");
  const filename = `${filenameSafe(clip.title ?? "clip")}-${ex.aspect_ratio.replace(":", "x")}-${ex.resolution}p${ex.captions ? "" : "-nocaptions"}.mp4`;
  await store.updateExport(ex.id, { status: "ready", storage_path: path, size_bytes: statSync(out).size, filename });
}

export const handlers: Record<Job["type"], (ctx: Ctx) => Promise<void>> = {
  analyze_video: analyzeVideo, render_clip: renderClipJob, export_clip: exportClipJob,
};

/** Runs one claimed job with heartbeat, cancellation, temp-dir cleanup and outcome reporting. */
export async function runJob(cfg: Config, store: Store, job: Job, log: (m: string) => void = console.log): Promise<"ok" | "retry" | "failed" | "cancelled"> {
  const workDir = join(cfg.tmpDir, job.id);
  mkdirSync(workDir, { recursive: true });
  const ac = new AbortController();
  let pct = 0, stage = "Starting", lastSent = 0;
  const ctx: Ctx = {
    cfg, store, job, signal: ac.signal, workDir,
    async progress(p, s) {
      pct = p; stage = s;
      if (Date.now() - lastSent < 1000 && p < 99) return;
      lastSent = Date.now();
      if (!(await store.touch(job.id, p, s))) { ac.abort(); throw new JobCancelled(); }
    },
  };
  const beat = setInterval(() => { store.touch(job.id, pct, stage).then((alive) => { if (!alive) ac.abort(); }).catch(() => {}); }, 20_000);
  try {
    await handlers[job.type](ctx);
    await store.complete(job.id);
    log(`job ${job.id} (${job.type}) done`);
    return "ok";
  } catch (e) {
    if (e instanceof JobCancelled || ac.signal.aborted) { log(`job ${job.id} cancelled`); return "cancelled"; }
    const msg = e instanceof Error ? e.message : String(e);
    const permanent = e instanceof PermanentError;
    const outcome = await store.fail(job.id, msg, !permanent);
    log(`job ${job.id} (${job.type}) ${outcome}: ${msg}`);
    if (outcome === "lost") return "cancelled"; // another worker owns this job now
    return outcome === "retry" ? "retry" : "failed";
  } finally {
    clearInterval(beat);
    rmSync(workDir, { recursive: true, force: true });
  }
}
