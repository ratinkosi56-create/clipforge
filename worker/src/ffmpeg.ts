import { spawn } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "./config.ts";
import { JobCancelled, PermanentError } from "./errors.ts";

/** Only plain file/HTTP(S) inputs: blocks playlist/concat tricks (e.g. an uploaded "video" that is really an HLS/concat/ffconcat text file pointing at local files). */
export const PROTOCOLS = "file,http,https,tcp,tls,crypto";
/** Container families we accept from user uploads; anything else (hls, concat, image2, lavfi...) is rejected. */
export const ALLOWED_FORMATS = ["mov", "mp4", "matroska", "webm", "avi", "mpegts", "flv", "ogg", "mpeg", "asf", "3gp", "m4a"];

/** Insert -protocol_whitelist before every -i so user-supplied files can't make ffmpeg read other resources. */
export function withInputGuards(args: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) { if (args[i] === "-i") out.push("-protocol_whitelist", PROTOCOLS); out.push(args[i]); }
  return out;
}

export type RunOpts = {
  durationSec?: number;                 // expected output duration, for progress
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
  cwd?: string;                         // working directory for the process (never chdir in-process)
};

/** Run FFmpeg, report progress via -progress, surface stderr on failure. */
export function runFfmpeg(cfg: Config, args: string[], opts: RunOpts = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const full = ["-hide_banner", "-nostdin", "-y", "-loglevel", "error", "-progress", "pipe:1", "-nostats", ...withInputGuards(args)];
    const child = spawn(cfg.ffmpeg, full, { stdio: ["ignore", "pipe", "pipe"], cwd: opts.cwd });
    let err = "";
    child.stderr.on("data", (d) => { err = (err + d).slice(-4000); });
    child.stdout.on("data", (d: Buffer) => {
      const m = /out_time_us=(\d+)/.exec(String(d));
      if (m && opts.durationSec && opts.onProgress) opts.onProgress(Math.min(1, Number(m[1]) / 1e6 / opts.durationSec));
    });
    const kill = () => child.kill("SIGKILL");
    opts.signal?.addEventListener("abort", kill, { once: true });
    const timer = opts.timeoutMs ? setTimeout(kill, opts.timeoutMs) : undefined;
    child.on("error", (e) => reject(new Error(`Could not start ffmpeg (${cfg.ffmpeg}): ${e.message}`)));
    child.on("close", (code) => {
      clearTimeout(timer);
      if (opts.signal?.aborted) return reject(new JobCancelled());
      if (code === 0) return resolve();
      reject(new Error(`ffmpeg exited with code ${code}: ${err.trim().split("\n").slice(-4).join(" | ")}`));
    });
  });
}

function capture(cmd: string, args: string[], signal?: AbortSignal): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], signal });
    const out: Buffer[] = []; let err = "";
    child.stdout.on("data", (d) => out.push(d));
    child.stderr.on("data", (d) => { err = (err + d).slice(-2000); });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`${cmd} exited with ${code}: ${err.trim()}`))));
  });
}

export type Probe = { duration: number; width: number; height: number; hasAudio: boolean; fps: number };

/** Inspect a local file or an HTTP(S) URL. Width/height are the displayed size (rotation applied). */
export async function probe(cfg: Config, input: string): Promise<Probe> {
  let raw: Buffer;
  try {
    raw = await capture(cfg.ffprobe, ["-v", "error", "-protocol_whitelist", PROTOCOLS, "-print_format", "json", "-show_format", "-show_streams", input]);
  } catch (e) {
    throw new PermanentError(`This file could not be read as a video (${String(e).slice(0, 200)})`);
  }
  const j = JSON.parse(raw.toString());
  const fmts = String(j.format?.format_name ?? "").split(",");
  if (!fmts.some((f) => ALLOWED_FORMATS.includes(f))) throw new PermanentError(`Unsupported container format "${j.format?.format_name}". Upload an MP4, MOV, MKV, WebM or AVI file.`);
  const v = (j.streams ?? []).find((s: any) => s.codec_type === "video" && s.disposition?.attached_pic !== 1);
  if (!v) throw new PermanentError("The file has no video stream.");
  const rot = Math.abs(Number((v.side_data_list ?? []).find((d: any) => d.rotation !== undefined)?.rotation ?? v.tags?.rotate ?? 0)) % 180 === 90;
  const [n, d] = String(v.avg_frame_rate ?? "0/1").split("/").map(Number);
  const duration = Number(j.format?.duration ?? v.duration ?? 0);
  if (!(duration > 0)) throw new PermanentError("Could not determine the video's duration.");
  return {
    duration,
    width: rot ? v.height : v.width,
    height: rot ? v.width : v.height,
    hasAudio: (j.streams ?? []).some((s: any) => s.codec_type === "audio"),
    fps: d ? n / d : 0,
  };
}

export type AudioChunk = { path: string; offset: number; duration: number };

/** Mono 16 kHz MP3 in fixed-length chunks, each far below the 25 MB transcription limit. */
export async function extractAudioChunks(cfg: Config, input: string, dir: string, opts: RunOpts & { chunkSec?: number } = {}): Promise<AudioChunk[]> {
  mkdirSync(dir, { recursive: true });
  const chunkSec = opts.chunkSec ?? 600;
  await runFfmpeg(cfg, [
    "-i", input, "-vn", "-map", "0:a:0", "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", "48k",
    "-f", "segment", "-segment_time", String(chunkSec), "-reset_timestamps", "1", join(dir, "chunk_%04d.mp3"),
  ], opts);
  const files = readdirSync(dir).filter((f) => /^chunk_\d+\.mp3$/.test(f)).sort();
  const chunks: AudioChunk[] = [];
  let offset = 0;
  for (const f of files) {
    const p = await probeAudioDuration(cfg, join(dir, f));
    chunks.push({ path: join(dir, f), offset, duration: p });
    offset += p;
  }
  return chunks;
}

async function probeAudioDuration(cfg: Config, file: string): Promise<number> {
  const out = await capture(cfg.ffprobe, ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file]);
  return Number(out.toString().trim()) || 0;
}

export async function makeThumbnail(cfg: Config, input: string, atSec: number, out: string, width = 480): Promise<void> {
  await runFfmpeg(cfg, ["-ss", String(Math.max(0, atSec)), "-i", input, "-frames:v", "1", "-vf", `scale=${width}:-2`, "-q:v", "4", out]);
}

/** Raw 8-bit grayscale frames, 192x108, one every `everySec` seconds, for subject positioning. */
export async function sampleGrayFrames(cfg: Config, input: string, start: number, dur: number, everySec: number, signal?: AbortSignal): Promise<Buffer[]> {
  const raw = await capture(cfg.ffmpeg, [
    "-hide_banner", "-loglevel", "error", "-nostdin", "-ss", String(start), "-t", String(dur), "-protocol_whitelist", PROTOCOLS, "-i", input,
    "-an", "-vf", `fps=1/${everySec},scale=192:108,format=gray`, "-f", "rawvideo", "-pix_fmt", "gray", "-",
  ], signal);
  const size = 192 * 108, frames: Buffer[] = [];
  for (let i = 0; i + size <= raw.length; i += size) frames.push(raw.subarray(i, i + size));
  return frames;
}
