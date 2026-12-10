import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "./config.ts";
import { buildAss } from "./captions.ts";
import { estimateFocusX } from "./focus.ts";
import { probe, runFfmpeg } from "./ffmpeg.ts";
import { aspectRatio, crfFor, outputSize, planReframe, reframeFilter } from "./geometry.ts";
import type { Aspect, CaptionStyle, Resolution, Word } from "./types.ts";

export type RenderOptions = {
  input: string;            // local path or signed HTTP(S) URL of the source video
  workDir: string;
  outPath: string;
  start: number;
  end: number;
  aspect: Aspect;
  resolution: Resolution;
  captions: { enabled: boolean; style?: CaptionStyle; words: Word[]; offsetMs?: number };
  focusX: number | null;    // null = estimate automatically
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
};

export type RenderResult = { focusX: number; hadCaptions: boolean; width: number; height: number };

/** Cut one clip from the source, reframe to the target aspect (no stretching), burn captions, encode MP4. */
export async function renderClip(cfg: Config, o: RenderOptions): Promise<RenderResult> {
  mkdirSync(o.workDir, { recursive: true });
  const dur = o.end - o.start;
  const src = await probe(cfg, o.input);
  const { w, h } = outputSize(o.aspect, o.resolution);

  let plan = planReframe(src.width, src.height, o.aspect, 0.5);
  let focusX = o.focusX ?? 0.5;
  if (plan.mode === "crop" && plan.cw < src.width) {
    if (o.focusX === null) focusX = await estimateFocusX(cfg, o.input, o.start, dur, plan.cw / src.width, o.signal);
    plan = planReframe(src.width, src.height, o.aspect, focusX);
  }

  let graph = reframeFilter(plan, w, h);
  let last = "base";
  let hadCaptions = false;

  if (o.captions.enabled) {
    const ass = buildAss({ words: o.captions.words, clipStart: o.start, clipEnd: o.end, offsetMs: o.captions.offsetMs, width: w, height: h, aspect: o.aspect, style: o.captions.style });
    if (ass) {
      writeFileSync(join(o.workDir, "captions.ass"), ass);
      // Relative file name + cwd = workDir keeps filter-escaping trivial.
      const fonts = cfg.fontsDir ? `:fontsdir=${cfg.fontsDir.replace(/[\\:']/g, "\\$&")}` : "";
      graph += `;[base]ass=captions.ass${fonts}[cap]`;
      last = "cap";
      hadCaptions = true;
    }
  }

  const fadeOut = Math.max(0, dur - 0.25);
  graph += `;[${last}]fade=t=in:st=0:d=0.15,fade=t=out:st=${fadeOut.toFixed(2)}:d=0.25[v]`;
  const args = ["-ss", o.start.toFixed(3), "-t", dur.toFixed(3), "-i", o.input, "-filter_complex", graph, "-map", "[v]"];
  if (src.hasAudio) {
    args.push("-af", `afade=t=in:st=0:d=0.12,afade=t=out:st=${fadeOut.toFixed(2)}:d=0.25`, "-map", "0:a:0", "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-ac", "2");
  }
  args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", String(crfFor(o.resolution)), "-profile:v", "high", "-pix_fmt", "yuv420p", "-r", "30",
    "-movflags", "+faststart", "-t", dur.toFixed(3), o.outPath);

  // cwd = workDir so the relative captions.ass path resolves; outPath must be absolute.
  await runFfmpeg(cfg, args, { durationSec: dur, onProgress: o.onProgress, signal: o.signal, timeoutMs: 30 * 60_000, cwd: o.workDir });

  return { focusX, hadCaptions, width: w, height: h };
}

export const targetRatio = aspectRatio;
