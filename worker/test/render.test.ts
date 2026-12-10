import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { renderClip } from "../src/render.ts";
import { cfg, ffprobeJson, grayFrame, makeVideo, meanAbsDiff, tmp } from "./helpers.ts";
import { probe } from "../src/ffmpeg.ts";
import type { Word } from "../src/types.ts";

const words: Word[] = "this is a real caption test with several words".split(" ").map((w, i) => ({ word: w, start: 5 + i * 0.5, end: 5.45 + i * 0.5 }));
const base = { captions: { enabled: false, words }, focusX: null as number | null };

test("16:9 source -> 9:16 720p: exact size, correct duration, audio preserved, H.264/AAC MP4", async () => {
  const d = tmp(); const src = join(d, "src.mp4"); makeVideo(src, { dur: 20 });
  const out = join(d, "out.mp4");
  const r = await renderClip(cfg, { ...base, input: src, workDir: d, outPath: out, start: 4, end: 14, aspect: "9:16", resolution: 720 });
  const j = ffprobeJson(out);
  const v = j.streams.find((s: any) => s.codec_type === "video"), a = j.streams.find((s: any) => s.codec_type === "audio");
  assert.equal(v.codec_name, "h264"); assert.equal(a.codec_name, "aac");
  assert.equal(`${v.width}x${v.height}`, "720x1280");
  assert.ok(Math.abs(Number(j.format.duration) - 10) < 0.2, `duration ${j.format.duration}`);
  assert.equal(r.hadCaptions, false);
});

test("1:1 and 16:9 outputs at 480p/1080p have exact dimensions", async () => {
  const d = tmp(); const src = join(d, "src.mp4"); makeVideo(src, { dur: 8 });
  for (const [aspect, res, size] of [["1:1", 480, "480x480"], ["16:9", 1080, "1920x1080"], ["9:16", 480, "480x854"]] as const) {
    const out = join(d, `o-${aspect.replace(":", "x")}-${res}.mp4`);
    await renderClip(cfg, { ...base, input: src, workDir: d, outPath: out, start: 1, end: 4, aspect, resolution: res });
    const v = ffprobeJson(out).streams.find((s: any) => s.codec_type === "video");
    assert.equal(`${v.width}x${v.height}`, size, `${aspect}@${res}`);
  }
});

test("cropping is not stretching: a manual focus moves the crop window", async () => {
  const d = tmp(); const src = join(d, "src.mp4"); makeVideo(src, { dur: 6 });
  const left = join(d, "l.mp4"), right = join(d, "r.mp4");
  await renderClip(cfg, { ...base, input: src, workDir: d, outPath: left, start: 1, end: 3, aspect: "9:16", resolution: 480, focusX: 0 });
  await renderClip(cfg, { ...base, input: src, workDir: d, outPath: right, start: 1, end: 3, aspect: "9:16", resolution: 480, focusX: 1 });
  const diff = meanAbsDiff(grayFrame(left, 1, 120, 214), grayFrame(right, 1, 120, 214));
  assert.ok(diff > 8, `left/right crops should differ clearly, diff=${diff}`);
});

test("captions are really burned in, and can be turned off", async () => {
  const d = tmp(); const src = join(d, "src.mp4"); makeVideo(src, { dur: 20 });
  const on = join(d, "on.mp4"), off = join(d, "off.mp4");
  const common = { input: src, workDir: d, start: 4, end: 14, aspect: "9:16" as const, resolution: 720 as const, focusX: 0.5 };
  const r = await renderClip(cfg, { ...common, outPath: on, captions: { enabled: true, words, style: { preset: "bold-pop" } } });
  await renderClip(cfg, { ...common, outPath: off, captions: { enabled: false, words } });
  assert.equal(r.hadCaptions, true);
  // words run 5.0s..9.5s absolute => 1.0s..5.5s into the clip. Compare the frame at 2.0s.
  const diff = meanAbsDiff(grayFrame(on, 2, 360, 640), grayFrame(off, 2, 360, 640));
  assert.ok(diff > 0.4, `caption pixels should differ from the uncaptioned render, diff=${diff}`);
  // ...but when no word is spoken (clip time 8s) the frames match.
  const quiet = meanAbsDiff(grayFrame(on, 8, 360, 640), grayFrame(off, 8, 360, 640));
  assert.ok(quiet < diff / 4, `no caption expected at 8s, diff=${quiet}`);
});

test("every caption preset renders without error", async () => {
  const d = tmp(); const src = join(d, "src.mp4"); makeVideo(src, { dur: 12 });
  for (const preset of ["classic", "bold-pop", "minimal", "neon", "boxed"]) {
    const out = join(d, `${preset}.mp4`);
    await renderClip(cfg, { input: src, workDir: d, outPath: out, start: 4, end: 10, aspect: "16:9", resolution: 480, focusX: null,
      captions: { enabled: true, words, style: { preset, position: "top", font: "Montserrat", color: "#00FF00" } } });
    assert.ok(Number(ffprobeJson(out).format.duration) > 5.5);
  }
});

test("portrait source -> 16:9 keeps the whole frame (blurred fill), no failure", async () => {
  const d = tmp(); const src = join(d, "p.mp4"); makeVideo(src, { w: 540, h: 960, dur: 6 });
  const out = join(d, "o.mp4");
  await renderClip(cfg, { ...base, input: src, workDir: d, outPath: out, start: 0, end: 4, aspect: "16:9", resolution: 720 });
  const v = ffprobeJson(out).streams.find((s: any) => s.codec_type === "video");
  assert.equal(`${v.width}x${v.height}`, "1280x720");
  // Centre shows the sharp foreground, edges the blurred copy: edge columns should be smoother than the centre.
  const f = grayFrame(out, 1, 320, 180);
  const grad = (x0: number, x1: number) => { let s = 0; for (let y = 0; y < 180; y++) for (let x = x0; x < x1 - 1; x++) s += Math.abs(f[y * 320 + x] - f[y * 320 + x + 1]); return s / (180 * (x1 - x0)); };
  assert.ok(grad(0, 40) < grad(120, 200), "edges should be blurrier than the centre");
});

test("source without audio renders (video only)", async () => {
  const d = tmp(); const src = join(d, "s.mp4"); makeVideo(src, { dur: 5, audio: false });
  const out = join(d, "o.mp4");
  await renderClip(cfg, { ...base, input: src, workDir: d, outPath: out, start: 0, end: 3, aspect: "1:1", resolution: 480 });
  assert.ok(!ffprobeJson(out).streams.some((s: any) => s.codec_type === "audio"));
});

test("phone-style rotated video is probed and framed using its displayed size", async () => {
  const d = tmp(); const src = join(d, "s.mp4"), rot = join(d, "rot.mp4");
  makeVideo(src, { w: 640, h: 360, dur: 4 });
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-display_rotation", "90", "-i", src, "-c", "copy", rot]);
  const p = await probe(cfg, rot);
  assert.equal(`${p.width}x${p.height}`, "360x640");
});

test("rendering from an HTTP URL with range requests works (as with signed storage URLs)", async () => {
  const http = await import("node:http"); const fs = await import("node:fs");
  const d = tmp(); const src = join(d, "s.mp4"); makeVideo(src, { dur: 30 });
  const size = fs.statSync(src).size; let ranged = 0;
  const srv = http.createServer((req, res) => {
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "");
    if (m) { ranged++; const s = +m[1], e = m[2] ? +m[2] : size - 1; res.writeHead(206, { "Content-Range": `bytes ${s}-${e}/${size}`, "Accept-Ranges": "bytes", "Content-Length": e - s + 1, "Content-Type": "video/mp4" }); fs.createReadStream(src, { start: s, end: e }).pipe(res); }
    else { res.writeHead(200, { "Accept-Ranges": "bytes", "Content-Length": size, "Content-Type": "video/mp4" }); fs.createReadStream(src).pipe(res); }
  }).listen(0);
  const port = (srv.address() as any).port;
  try {
    const out = join(d, "o.mp4");
    await renderClip(cfg, { ...base, input: `http://127.0.0.1:${port}/s.mp4?token=abc`, workDir: d, outPath: out, start: 20, end: 25, aspect: "9:16", resolution: 480 });
    assert.ok(Math.abs(Number(ffprobeJson(out).format.duration) - 5) < 0.3);
    assert.ok(ranged > 0, "ffmpeg should have used range requests");
  } finally { srv.close(); }
});
