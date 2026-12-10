import { test } from "node:test";
import assert from "node:assert/strict";
import { assColor, assTime, buildAss, cleanText, paginate, resolveStyle } from "../src/captions.ts";
import { outputSize, planReframe, reframeFilter } from "../src/geometry.ts";
import { ensureSegments, makeWindows, resolveCandidate, selectClips, wordsBetween, transcriptForWindow, perWindowCount } from "../src/analysis.ts";
import { focusFromFrames } from "../src/focus.ts";
import type { Segment, Word } from "../src/types.ts";

// ---------- captions ----------
test("ASS colour and time formats", () => {
  assert.equal(assColor("#FFD400"), "&H0000D4FF"); // BGR order
  assert.equal(assColor("#000000", 0x80), "&H80000000");
  assert.equal(assTime(3725.456), "1:02:05.46");
  assert.equal(assTime(-1), "0:00:00.00");
});

test("caption text cannot inject ASS override tags", () => {
  assert.equal(cleanText("hi {\\fs200}there\\N"), "hi fs200there" + "N");
  const ass = buildAss({ words: [{ word: "{\\an8}Hello", start: 0, end: 1 }], clipStart: 0, clipEnd: 2, width: 720, height: 1280, aspect: "9:16", style: { highlight: false } })!;
  assert.ok(!ass.includes("\\an8"));
});

test("style resolution: presets, overrides and invalid values", () => {
  assert.equal(resolveStyle({ preset: "neon" }).highlightColor, "#00F0FF");
  assert.equal(resolveStyle({ preset: "nope" }).font, "Open Sans");                   // falls back to default preset
  assert.equal(resolveStyle({ font: "Comic Sans" }).font, "Open Sans");               // not in allow-list
  assert.equal(resolveStyle({ color: "red" }).color, "#FFFFFF");                      // invalid hex ignored
  assert.equal(resolveStyle({ sizePct: 99 }).sizePct, 12);                            // clamped
  assert.equal(resolveStyle({ preset: "minimal", highlight: true }).highlight, true); // explicit override wins
});

const W = (s: string, t0: number, step = 0.4): Word[] => s.split(" ").map((w, i) => ({ word: w, start: t0 + i * step, end: t0 + i * step + step * 0.9 }));

test("paginate respects word count, characters and pauses", () => {
  assert.equal(paginate(W("a b c d e f g", 0), 3, 99).length, 3);
  assert.equal(paginate(W("incredible extraordinary unbelievable", 0), 5, 20).length, 3);
  const gap = [...W("one two", 0), ...W("three four", 5)];
  assert.equal(paginate(gap, 5, 99).length, 2);
});

test("ASS: one event per word with exactly that word highlighted; times relative to clip start", () => {
  const ass = buildAss({ words: W("alpha beta gamma", 10), clipStart: 9.5, clipEnd: 15, width: 720, height: 1280, aspect: "9:16", style: { preset: "classic" } })!;
  const events = ass.split("\n").filter((l) => l.startsWith("Dialogue"));
  assert.equal(events.length, 3);
  assert.match(events[0], /Dialogue: 0,0:00:00\.50,/);               // 10.0 - 9.5
  events.forEach((e, i) => assert.equal((e.match(/\{\\c/g) ?? []).length, 1, `event ${i} highlights one word`));
  assert.match(events[1], /alpha \{\\c&H0000D4FF\}beta\{\\r\} gamma/);
});

test("ASS: no highlight => one event per page; offset shifts timing; empty => null", () => {
  const base = { clipStart: 0, clipEnd: 10, width: 1280, height: 720, aspect: "16:9" as const };
  const a = buildAss({ ...base, words: W("a b c", 1), style: { highlight: false } })!;
  assert.equal(a.split("\n").filter((l) => l.startsWith("Dialogue")).length, 1);
  const shifted = buildAss({ ...base, words: W("a b c", 1), offsetMs: 500, style: { highlight: false } })!;
  assert.match(shifted, /Dialogue: 0,0:00:01\.50,/);
  assert.equal(buildAss({ ...base, words: [], style: {} }), null);
  assert.equal(buildAss({ ...base, words: W("late", 50), style: {} }), null); // outside the clip
});

test("ASS: uppercase, position and vertical safe area", () => {
  const top = buildAss({ words: W("hello", 0), clipStart: 0, clipEnd: 2, width: 720, height: 1280, aspect: "9:16", style: { position: "top", uppercase: true, highlight: false } })!;
  assert.match(top, /HELLO/);
  assert.match(top, /,8,50,50,154,1\n/); // alignment 8 (top), marginV = 12% of 1280
});

// ---------- geometry ----------
test("output sizes are even and exact", () => {
  assert.deepEqual(outputSize("9:16", 1080), { w: 1080, h: 1920 });
  assert.deepEqual(outputSize("9:16", 720), { w: 720, h: 1280 });
  assert.deepEqual(outputSize("9:16", 480), { w: 480, h: 854 });
  assert.deepEqual(outputSize("16:9", 720), { w: 1280, h: 720 });
  assert.deepEqual(outputSize("1:1", 480), { w: 480, h: 480 });
});

test("reframe plans never stretch", () => {
  const p = planReframe(1920, 1080, "9:16", 0.5);
  assert.deepEqual(p, { mode: "crop", cw: 608, ch: 1080, x: 656, y: 0 });
  assert.equal((planReframe(1920, 1080, "9:16", 0) as any).x, 0);
  assert.equal((planReframe(1920, 1080, "9:16", 1) as any).x, 1920 - 608);
  assert.deepEqual(planReframe(1920, 1080, "16:9"), { mode: "crop", cw: 1920, ch: 1080, x: 0, y: 0 });
  assert.equal(planReframe(1080, 1920, "16:9").mode, "blur-fit");           // vertical -> landscape keeps full frame
  const slight = planReframe(1440, 1080, "16:9") as any;                      // 4:3 -> 16:9 crops vertically
  assert.equal(slight.mode, "crop"); assert.equal(slight.cw, 1440); assert.equal(slight.ch, 810);
  const sq = planReframe(1080, 1080, "9:16", 0.5) as any;
  assert.ok(Math.abs(sq.cw / sq.ch - 9 / 16) < 0.01);
  assert.match(reframeFilter(p, 720, 1280), /crop=608:1080:656:0,scale=720:1280/);
});

// ---------- clip selection ----------
const seg = (start: number, end: number, text = "x"): Segment => ({ start, end, text });
// 20 segments of 5s: 0-100s
const segs: Segment[] = Array.from({ length: 20 }, (_, i) => seg(i * 5, i * 5 + 4.8, `sentence ${i}.`));
const words: Word[] = segs.flatMap((s, i) => [{ word: `w${i}a`, start: s.start + 0.1, end: s.start + 1 }, { word: `w${i}b`, start: s.end - 1, end: s.end - 0.1 }]);
const cand = (s: number, e: number, score = 80) => ({ start_segment: s, end_segment: e, title: "  A  title ", score, category: "story", reason: "because" });

test("clip boundaries come from real segments and words, with small padding that never crosses neighbours", () => {
  const r = resolveCandidate(cand(4, 9), segs, words, 100, 20, 45)!;
  assert.ok(r, "resolved");
  assert.ok(r.start <= words.find((w) => w.word === "w4a")!.start && r.start >= words.find((w) => w.word === "w3b")!.end, `start ${r.start}`);
  assert.ok(r.end >= words.find((w) => w.word === "w9b")!.end && r.end <= words.find((w) => w.word === "w10a")!.start, `end ${r.end}`);
  assert.equal(r.title, "A title");
});

test("duration limits: trims long candidates, extends short ones, rejects impossible ones", () => {
  const long = resolveCandidate(cand(0, 19), segs, words, 100, 20, 30)!;
  assert.ok(long.end - long.start <= 31.5 && long.end - long.start >= 19);
  const short = resolveCandidate(cand(5, 5), segs, words, 100, 20, 40)!;
  assert.ok(short.end - short.start >= 19);
  assert.equal(resolveCandidate(cand(5, 5), [seg(0, 100, "one huge segment")], [], 100, 5, 30), null);
});

test("invalid model output is rejected, not clamped into something random", () => {
  assert.equal(resolveCandidate(cand(-1, 3), segs, words, 100, 10, 60), null);
  assert.equal(resolveCandidate(cand(3, 99), segs, words, 100, 10, 60), null);
  assert.equal(resolveCandidate(cand(8, 3), segs, words, 100, 10, 60), null);
  assert.equal(resolveCandidate({ ...cand(1, 5), start_segment: 1.5 as any }, segs, words, 100, 10, 60), null);
});

test("scores are clamped; unknown categories fall back", () => {
  const r = resolveCandidate({ ...cand(2, 7, 250), category: "weird" }, segs, words, 100, 20, 45)!;
  assert.equal(r.score, 100); assert.equal(r.category, "other");
});

test("selectClips: best scores first, overlaps dropped, count respected", () => {
  const mk = (start: number, end: number, score: number) => ({ start, end, score, title: "t", category: "hook", reason: "" });
  const out = selectClips([mk(0, 30, 70), mk(10, 40, 90), mk(60, 90, 60), mk(100, 130, 80)], 3);
  assert.deepEqual(out.map((c) => c.score), [90, 80, 60]);
  assert.equal(selectClips([mk(0, 30, 70), mk(60, 90, 60)], 1).length, 1);
});

test("windows cover a long transcript with overlap, and a short one in a single window", () => {
  assert.deepEqual(makeWindows(segs), [[0, 19]]);
  const long = Array.from({ length: 1000 }, (_, i) => seg(i * 10, i * 10 + 9)); // ~10,000 s
  const ws = makeWindows(long, 900, 60);
  assert.ok(ws.length >= 11 && ws.length <= 13, `windows=${ws.length}`);
  assert.equal(ws[0][0], 0); assert.equal(ws[ws.length - 1][1], 999);
  for (let i = 1; i < ws.length; i++) { assert.ok(ws[i][0] <= ws[i - 1][1], "windows overlap"); assert.ok(ws[i][0] > ws[i - 1][0], "windows advance"); }
  assert.deepEqual(makeWindows([]), []);
});

test("transcript prompt lists absolute segment indices; segments rebuilt from words when missing", () => {
  const t = transcriptForWindow(segs, [3, 4]);
  assert.match(t, /^\[3\] \(0:15, 5s\) sentence 3\.\n\[4\] \(0:20, 5s\) sentence 4\.$/);
  const rebuilt = ensureSegments([], [...W("hello there.", 0), ...W("next one", 10)]);
  assert.equal(rebuilt.length, 2);
  assert.equal(wordsBetween(words, 0, 5).length, 2);
  assert.equal(perWindowCount(5, 1), 9 > 8 ? 8 : 9);
});

// ---------- subject positioning heuristic ----------
test("focus heuristic follows activity: bright detailed region on the right pulls the window right", () => {
  const W_ = 192, H_ = 108, frame = (cx: number) => { const f = new Uint8Array(W_ * H_).fill(100); for (let y = 0; y < H_; y++) for (let x = cx - 12; x < cx + 12; x++) f[y * W_ + x] = (x + y) % 2 ? 220 : 40; return f; };
  const win = 0.32; // 9:16 window on 16:9 source ~ 32% of width
  assert.ok(focusFromFrames([frame(150), frame(152), frame(149)], win) > 0.8);
  assert.ok(focusFromFrames([frame(40), frame(42)], win) < 0.2);
  assert.equal(focusFromFrames([new Uint8Array(W_ * H_).fill(90)], win), 0.5, "flat frames => centre");
  assert.equal(focusFromFrames([], win), 0.5);
  assert.equal(focusFromFrames([frame(150)], 1), 0.5, "no crop needed => centre");
});
