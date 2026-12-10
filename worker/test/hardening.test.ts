import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { probe, runFfmpeg } from "../src/ffmpeg.ts";
import { cfg, makeVideo, tmp } from "./helpers.ts";

test("a text file disguised as .mp4 (ffconcat pointing at another file) is rejected, not followed", async () => {
  const d = tmp(); const real = join(d, "real.mp4"); makeVideo(real, { dur: 2 });
  const evil = join(d, "evil.mp4");
  writeFileSync(evil, `ffconcat version 1.0\nfile '${real}'\n`);
  await assert.rejects(probe(cfg, evil), /could not be read|Unsupported container|no video/i);
});

test("HLS playlist disguised as a video is rejected", async () => {
  const d = tmp(); const evil = join(d, "evil.mp4");
  writeFileSync(evil, "#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:5,\nfile:///etc/passwd\n#EXT-X-ENDLIST\n");
  await assert.rejects(probe(cfg, evil));
});

test("network protocols other than http(s) are not allowed as inputs (ftp/smb/etc. blocked by whitelist)", async () => {
  await assert.rejects(runFfmpeg(cfg, ["-i", "ftp://127.0.0.1:1/x.mp4", "-f", "null", "-"]), /protocol not on whitelist|not on whitelist|Protocol/i);
});

test("legit MP4 and MKV pass the container allowlist", async () => {
  const d = tmp(); const a = join(d, "a.mp4"), b = join(d, "b.mkv"); makeVideo(a, { dur: 2 });
  await runFfmpeg(cfg, ["-i", a, "-c", "copy", b]);
  assert.ok((await probe(cfg, a)).duration > 1); assert.ok((await probe(cfg, b)).duration > 1);
});

import { estimateWords, transcribeFile } from "../src/openai.ts";
import http from "node:http";

test("estimateWords: monotone, inside the segment, covers every word", () => {
  const w = estimateWords([{ start: 10, end: 14, text: "hello brave new world" }]);
  assert.equal(w.length, 4);
  assert.ok(Math.abs(w[0].start - 10) < 1e-9 && Math.abs(w[3].end - 14) < 1e-9);
  for (let i = 1; i < w.length; i++) assert.ok(Math.abs(w[i].start - w[i - 1].end) < 1e-9);
});

async function fakeProvider(body: object) {
  const srv = http.createServer((req, res) => { req.resume(); req.on("end", () => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(body)); }); });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
  return { url: `http://127.0.0.1:${(srv.address() as any).port}`, close: () => srv.close() };
}

test("provider without word timestamps: strict by default, approximate only when opted in", async () => {
  const p = await fakeProvider({ text: "hello world again", language: "en", duration: 3, segments: [{ start: 0, end: 3, text: "hello world again" }] });
  const d = tmp(); const f = join(d, "a.mp3"); writeFileSync(f, "x");
  const base = { ...cfg, transcribeBase: p.url, transcribeKey: "k", transcribeModel: "gpt-transcribe" };
  await assert.rejects(transcribeFile(base, f), /no word timestamps/);
  const t = await transcribeFile({ ...base, allowEstimatedWords: true }, f);
  assert.equal(t.words.length, 3);
  p.close();
});

test("transcription uses its own base URL/key, independent of the OpenAI analysis settings", async () => {
  let seen = "";
  const srv = http.createServer((req, res) => { seen = String(req.headers.authorization); req.resume(); req.on("end", () => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ text: "a b", words: [{ word: "a", start: 0, end: 1 }, { word: "b", start: 1, end: 2 }], segments: [] })); }); });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
  const d = tmp(); const f = join(d, "a.mp3"); writeFileSync(f, "x");
  await transcribeFile({ ...cfg, openaiKey: "OPENAI", transcribeKey: "GROQ", transcribeBase: `http://127.0.0.1:${(srv.address() as any).port}` }, f);
  assert.equal(seen, "Bearer GROQ"); srv.close();
});
