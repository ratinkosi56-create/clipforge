import type { Aspect, Resolution } from "./types.ts";

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Output pixel size. `resolution` is the short side: 720 -> 720x1280 (9:16), 1280x720 (16:9), 720x720 (1:1). */
export function outputSize(aspect: Aspect, resolution: Resolution): { w: number; h: number } {
  if (aspect === "9:16") return { w: even(resolution), h: even((resolution * 16) / 9) };
  if (aspect === "16:9") return { w: even((resolution * 16) / 9), h: even(resolution) };
  return { w: even(resolution), h: even(resolution) };
}

export const aspectRatio = (a: Aspect) => (a === "9:16" ? 9 / 16 : a === "16:9" ? 16 / 9 : 1);

export type Reframe =
  | { mode: "crop"; cw: number; ch: number; x: number; y: number }
  | { mode: "blur-fit" };

/**
 * Decide how to fit the source into the target aspect without stretching.
 * - Source wider than target: crop a window horizontally, positioned by focusX (0 = left, 1 = right).
 * - Source slightly narrower: crop vertically, biased toward the top where faces usually are.
 * - Source much narrower (e.g. vertical phone video to 16:9): keep everything, fill the sides with a blurred copy.
 */
export function planReframe(srcW: number, srcH: number, aspect: Aspect, focusX = 0.5): Reframe {
  const tr = aspectRatio(aspect);
  const sr = srcW / srcH;
  const fx = Math.min(1, Math.max(0, focusX));
  if (sr >= tr * 0.999) {
    const cw = Math.min(srcW, even(srcH * tr));
    const x = Math.round(((srcW - cw) * fx) / 2) * 2;
    return { mode: "crop", cw, ch: even(srcH), x, y: 0 };
  }
  const lost = 1 - sr / tr; // share of the height a vertical crop would remove
  if (lost > 0.35) return { mode: "blur-fit" };
  const ch = Math.min(srcH, even(srcW / tr));
  return { mode: "crop", cw: even(srcW), ch, x: 0, y: Math.round(((srcH - ch) * 0.35) / 2) * 2 };
}

/** FFmpeg filter chain producing [base] at exactly w x h. */
export function reframeFilter(plan: Reframe, w: number, h: number): string {
  if (plan.mode === "crop") {
    return `[0:v]crop=${plan.cw}:${plan.ch}:${plan.x}:${plan.y},scale=${w}:${h}:flags=lanczos,setsar=1[base]`;
  }
  return (
    `[0:v]split=2[bg][fg];` +
    `[bg]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},boxblur=24:3[b];` +
    `[fg]scale=${w}:${h}:force_original_aspect_ratio=decrease[f];` +
    `[b][f]overlay=(W-w)/2:(H-h)/2,setsar=1[base]`
  );
}

export const crfFor = (res: Resolution) => (res >= 1080 ? 20 : res >= 720 ? 21 : 23);
