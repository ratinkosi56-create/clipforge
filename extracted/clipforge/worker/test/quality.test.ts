import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { renderClip } from "../src/render.ts";
import { cfg, tmp } from "./helpers.ts";
import type { Word } from "../src/types.ts";

const FLASH = "between(t,2,2.1)+between(t,5,5.1)+between(t,8,8.1)";
function clickTrack(path: string) {
  execFileSync("ffmpeg", ["-y", "-loglevel", "error",
    "-f", "lavfi", "-i", `color=c=black:s=1280x720:r=30:d=12,drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill:enable='${FLASH}'`,
    "-f", "lavfi", "-i", `aevalsrc='sin(2*PI*1000*t)*(${FLASH})':s=44100:d=12`,
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", path]);
}
/** times (s) at which luma jumps above half scale */
function flashTimes(path: string): number[] {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", path, "-an", "-vf", "fps=60,scale=16:9,format=gray", "-f", "rawvideo", "-"], { maxBuffer: 1 << 28 });
  const n = 16 * 9, out: number[] = []; let on = false;
  for (let i = 0; i + n <= raw.length; i += n) { let s = 0; for (let k = 0; k < n; k++) s += raw[i + k]; const bright = s / n > 128; if (bright && !on) out.push(i / n / 60); on = bright; }
  return out;
}
/** onset times (s) of the 1 kHz beep: first 2 ms window above the threshold after silence */
function beepTimes(path: string): number[] {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], { maxBuffer: 1 << 28 });
  const win = 32, out: number[] = []; let on = false;
  for (let i = 0; i + win * 2 <= raw.length; i += win * 2) { let e = 0; for (let k = 0; k < win; k++) { const v = raw.readInt16LE(i + k * 2); e += v * v; } const loud = Math.sqrt(e / win) > 2500; if (loud && !on) out.push(i / 2 / 16000); on = loud; }
  return out;
}

test("A/V sync: flash and beep land together (< 50 ms) after trim + 9:16 reframe, at the right absolute offsets", async () => {
  const d = tmp(); const src = join(d, "click.mp4"); clickTrack(src);
  assert.deepEqual(flashTimes(src).map((t) => +t.toFixed(1)), [2, 5, 8], "fixture itself is aligned");
  const out = join(d, "o.mp4");
  await renderClip(cfg, { input: src, workDir: d, outPath: out, start: 1.0, end: 9.5, aspect: "9:16", resolution: 720, captions: { enabled: false, words: [] }, focusX: 0.5 });
  const v = flashTimes(out), a = beepTimes(out);
  assert.equal(v.length, 3, `flashes ${v}`); assert.equal(a.length, 3, `beeps ${a}`);
  const expect = [1, 4, 7];
  const rows = expect.map((e, i) => ({ e, v: v[i], a: a[i], av: Math.abs(v[i] - a[i]) }));
  console.log("   A/V sync table (expected, video, audio, |v-a| ms):", rows.map((r) => `${r.e}s: v=${r.v.toFixed(3)} a=${r.a.toFixed(3)} d=${(r.av * 1000).toFixed(0)}ms`).join(" | "));
  for (const r of rows) { assert.ok(r.av < 0.05, `A/V offset ${r.av}`); assert.ok(Math.abs(r.v - r.e) < 0.08, `video flash at ${r.v}, expected ${r.e}`); assert.ok(Math.abs(r.a - r.e) < 0.08, `beep at ${r.a}, expected ${r.e}`); }
});

test("caption timing: text appears at the first word's start and leaves after the last word's end (clip offset applied)", async () => {
  const d = tmp(); const src = join(d, "black.mp4");
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=black:s=1280x720:r=30:d=12", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", "12", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", src]);
  // absolute 4.0-5.4 s; clip starts at 1.0 s => on screen 3.0-4.4 s
  const words: Word[] = [{ word: "one", start: 4.0, end: 4.4 }, { word: "two", start: 4.5, end: 4.9 }, { word: "three", start: 5.0, end: 5.4 }];
  for (const preset of ["classic", "bold-pop", "boxed"] as const) {
    const out = join(d, `c-${preset}.mp4`);
    await renderClip(cfg, { input: src, workDir: d, outPath: out, start: 1.0, end: 9.0, aspect: "9:16", resolution: 720, captions: { enabled: true, words, style: { preset } }, focusX: 0.5 });
    const raw = execFileSync("ffmpeg", ["-v", "error", "-i", out, "-an", "-vf", "fps=30,scale=90:160,format=gray", "-f", "rawvideo", "-"], { maxBuffer: 1 << 28 });
    const n = 90 * 160, lit: number[] = [];
    for (let i = 0, f = 0; i + n <= raw.length; i += n, f++) { let mx = 0; for (let k = 0; k < n; k++) if (raw[i + k] > mx) mx = raw[i + k]; if (mx > 40) lit.push(f / 30); }
    assert.ok(lit.length > 10, `${preset}: captions visible`);
    const first = lit[0], last = lit[lit.length - 1];
    console.log(`   ${preset}: caption visible ${first.toFixed(2)}s .. ${last.toFixed(2)}s (words on screen 3.00..4.40)`);
    assert.ok(Math.abs(first - 3.0) < 0.12, `${preset} first ${first}`);
    assert.ok(last >= 4.3 && last < 4.7, `${preset} last ${last}`);
  }
});

test("fidelity: 16:9 -> 16:9 720p keeps PSNR > 40 dB and SSIM > 0.99 against the source (fade-in/out frames excluded)", async () => {
  const d = tmp(); const src = join(d, "s.mp4");
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30:duration=10", "-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv420p", src]);
  const out = join(d, "o.mp4");
  await renderClip(cfg, { input: src, workDir: d, outPath: out, start: 2, end: 8, aspect: "16:9", resolution: 720, captions: { enabled: false, words: [] }, focusX: 0.5 });
  const r = spawnSync("ffmpeg", ["-hide_banner", "-ss", "0.4", "-t", "5.2", "-i", out, "-ss", "2.4", "-t", "5.2", "-i", src, "-lavfi", "[0:v][1:v]psnr;[0:v][1:v]ssim", "-f", "null", "-"], { encoding: "utf8" });
  const psnr = Number(/PSNR.*average:([\d.]+)/.exec(r.stderr)?.[1]), ssim = Number(/SSIM.*All:([\d.]+)/.exec(r.stderr)?.[1]);
  console.log(`   PSNR=${psnr} dB  SSIM=${ssim}`);
  assert.ok(psnr > 40, `PSNR ${psnr}`); assert.ok(ssim > 0.99, `SSIM ${ssim}`);
});
