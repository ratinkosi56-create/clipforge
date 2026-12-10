import type { Config } from "./config.ts";
import { sampleGrayFrames } from "./ffmpeg.ts";

const W = 192, H = 108;

/**
 * Pick the horizontal position of a vertical/square crop window.
 *
 * Heuristic, not face detection: it measures detail (edges) and motion per column over sampled frames,
 * lightly favours the centre, and returns the window position holding the most visual activity.
 * That follows a speaker or the main action in most talking-head and interview footage, but can be
 * wrong on busy scenes. Users can override it with a manual slider in the editor.
 */
export function focusFromFrames(frames: Uint8Array[], windowFraction: number): number {
  if (windowFraction >= 0.99 || frames.length === 0) return 0.5;
  const energy = new Float64Array(W);
  frames.forEach((f, k) => {
    for (let y = 0; y < H - 1; y++) {
      for (let x = 0; x < W - 1; x++) {
        const p = y * W + x;
        let e = Math.abs(f[p] - f[p + 1]) + Math.abs(f[p] - f[p + W]);
        if (k > 0) e += 2 * Math.abs(f[p] - frames[k - 1][p]);
        energy[x] += e;
      }
    }
  });
  const win = Math.max(1, Math.round(W * windowFraction));
  for (let x = 0; x < W; x++) energy[x] *= 1 + 0.3 * (1 - Math.abs(x - W / 2) / (W / 2));
  const prefix = new Float64Array(W + 1);
  for (let x = 0; x < W; x++) prefix[x + 1] = prefix[x] + energy[x];
  if (prefix[W] === 0) return 0.5;
  const sums: number[] = [];
  let bestSum = -1;
  for (let x0 = 0; x0 + win <= W; x0++) {
    const s = prefix[x0 + win] - prefix[x0];
    sums.push(s);
    if (s > bestSum) bestSum = s;
  }
  // Many windows can contain the whole subject; take the middle of that plateau so the subject sits
  // in the centre of the crop instead of against its edge.
  const near = sums.map((s, i) => (s >= bestSum * 0.985 ? i : -1)).filter((i) => i >= 0);
  const best = near[Math.floor(near.length / 2)];
  return Math.min(1, Math.max(0, best / Math.max(1, W - win)));
}

export async function estimateFocusX(cfg: Config, input: string, start: number, dur: number, windowFraction: number, signal?: AbortSignal): Promise<number> {
  try {
    const every = Math.max(1, dur / 10);
    return focusFromFrames(await sampleGrayFrames(cfg, input, start, dur, every, signal), windowFraction);
  } catch {
    return 0.5; // never fail a render over positioning
  }
}
