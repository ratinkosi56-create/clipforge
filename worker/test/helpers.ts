import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Config } from "../src/config.ts";

export const cfg: Config = {
  supabaseUrl: "http://x", serviceKey: "x", bucket: "videos", openaiBase: "http://127.0.0.1:0", transcribeModel: "whisper-1", transcribeBase: "http://127.0.0.1:0", allowEstimatedWords: false,
  concurrency: 1, pollMs: 100, ffmpeg: "ffmpeg", ffprobe: "ffprobe", maxVideoSeconds: 4 * 3600, audioChunkSec: 600, tmpDir: "/tmp/clipforge-test", workerId: "test", jobTypes: [], staleSeconds: 120, shutdownGraceMs: 1000,
};

export const tmp = (p = "cf-") => mkdtempSync(join(tmpdir(), p));

/** Synthetic test footage: moving test pattern + 440 Hz tone. NOT real speech. */
export function makeVideo(path: string, o: { w?: number; h?: number; dur?: number; audio?: boolean } = {}) {
  const { w = 1280, h = 720, dur = 20, audio = true } = o;
  const args = ["-y", "-loglevel", "error", "-f", "lavfi", "-i", `testsrc2=size=${w}x${h}:rate=30:duration=${dur}`];
  if (audio) args.push("-f", "lavfi", "-i", `sine=frequency=440:duration=${dur}`);
  args.push("-c:v", "libx264", "-pix_fmt", "yuv420p");
  if (audio) args.push("-c:a", "aac", "-shortest");
  execFileSync("ffmpeg", [...args, path]);
}

export function ffprobeJson(path: string) {
  return JSON.parse(execFileSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", path]).toString());
}

/** Raw gray frame at time t, scaled to w x h, for pixel comparisons. */
export function grayFrame(path: string, t: number, w: number, h: number): Buffer {
  return execFileSync("ffmpeg", ["-v", "error", "-ss", String(t), "-i", path, "-frames:v", "1", "-vf", `scale=${w}:${h},format=gray`, "-f", "rawvideo", "-"], { maxBuffer: 1 << 26 });
}

export const meanAbsDiff = (a: Buffer, b: Buffer) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
