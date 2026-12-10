import type { Aspect, CaptionStyle, Word } from "./types.ts";

type Preset = Required<Pick<CaptionStyle, "font" | "sizePct" | "color" | "highlightColor" | "position" | "uppercase" | "highlight" | "wordsPerLine">> & {
  outline: number; shadow: number; box?: boolean;
};

export const FONTS = ["Montserrat", "Inter", "Roboto", "Open Sans", "Poppins"] as const;

export const PRESETS: Record<string, Preset> = {
  classic: { font: "Open Sans", sizePct: 4.6, color: "#FFFFFF", highlightColor: "#FFD400", position: "bottom", uppercase: false, highlight: true, wordsPerLine: 5, outline: 3, shadow: 1 },
  "bold-pop": { font: "Montserrat", sizePct: 6, color: "#FFFFFF", highlightColor: "#FFE600", position: "middle", uppercase: true, highlight: true, wordsPerLine: 3, outline: 4.5, shadow: 2 },
  minimal: { font: "Inter", sizePct: 4, color: "#FFFFFF", highlightColor: "#FFFFFF", position: "bottom", uppercase: false, highlight: false, wordsPerLine: 6, outline: 1.5, shadow: 1.5 },
  neon: { font: "Montserrat", sizePct: 5.4, color: "#FFFFFF", highlightColor: "#00F0FF", position: "bottom", uppercase: true, highlight: true, wordsPerLine: 4, outline: 3.5, shadow: 0 },
  boxed: { font: "Roboto", sizePct: 4.6, color: "#FFFFFF", highlightColor: "#FFD400", position: "bottom", uppercase: false, highlight: true, wordsPerLine: 5, outline: 10, shadow: 0, box: true },
};
export const DEFAULT_PRESET = "classic";

const HEX = /^#[0-9a-fA-F]{6}$/;

export function resolveStyle(style: CaptionStyle = {}) {
  const base = PRESETS[style.preset ?? ""] ?? PRESETS[DEFAULT_PRESET];
  return {
    ...base,
    font: style.font && (FONTS as readonly string[]).includes(style.font) ? style.font : base.font,
    sizePct: clamp(style.sizePct ?? base.sizePct, 2, 12),
    color: style.color && HEX.test(style.color) ? style.color : base.color,
    highlightColor: style.highlightColor && HEX.test(style.highlightColor) ? style.highlightColor : base.highlightColor,
    position: style.position ?? base.position,
    uppercase: style.uppercase ?? base.uppercase,
    highlight: style.highlight ?? base.highlight,
    wordsPerLine: Math.round(clamp(style.wordsPerLine ?? base.wordsPerLine, 1, 10)),
  };
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** "#RRGGBB" -> ASS "&H00BBGGRR" */
export function assColor(hex: string, alpha = 0): string {
  const r = hex.slice(1, 3), g = hex.slice(3, 5), b = hex.slice(5, 7);
  return `&H${alpha.toString(16).padStart(2, "0").toUpperCase()}${b}${g}${r}`.toUpperCase();
}

export function assTime(sec: number): string {
  const cs = Math.max(0, Math.round(sec * 100));
  const h = Math.floor(cs / 360000), m = Math.floor((cs % 360000) / 6000), s = Math.floor((cs % 6000) / 100), c = cs % 100;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(c).padStart(2, "0")}`;
}

/** Strip anything that could be read as ASS markup. */
export function cleanText(t: string): string {
  return t.replace(/[{}\\]/g, "").replace(/[\r\n]+/g, " ").trim();
}

type Page = { words: Word[]; start: number; end: number };

/** Group words into on-screen lines: by word count, character budget and pauses. */
export function paginate(words: Word[], wordsPerLine: number, maxChars: number): Page[] {
  const pages: Page[] = [];
  let cur: Word[] = [];
  const flush = () => { if (cur.length) { pages.push({ words: cur, start: cur[0].start, end: cur[cur.length - 1].end }); cur = []; } };
  for (const w of words) {
    const prev = cur[cur.length - 1];
    const chars = cur.reduce((n, x) => n + x.word.length + 1, 0) + w.word.length;
    if (prev && (cur.length >= wordsPerLine || chars > maxChars || w.start - prev.end > 0.8)) flush();
    cur.push(w);
  }
  flush();
  // Hold a page until the next one begins when the gap is tiny, so captions don't flicker.
  for (let i = 0; i < pages.length - 1; i++) {
    const gap = pages[i + 1].start - pages[i].end;
    if (gap > 0 && gap < 0.3) pages[i].end = pages[i + 1].start;
  }
  return pages;
}

export type AssOptions = {
  words: Word[];          // absolute source times
  clipStart: number;
  clipEnd: number;
  offsetMs?: number;
  width: number;
  height: number;
  aspect: Aspect;
  style?: CaptionStyle;
};

/** Build an ASS subtitle file with word-by-word highlighting. Returns null when there is nothing to show. */
export function buildAss(o: AssOptions): string | null {
  const st = resolveStyle(o.style);
  const dur = o.clipEnd - o.clipStart;
  const off = (o.offsetMs ?? 0) / 1000;

  const words: Word[] = o.words
    .map((w) => ({ word: cleanText(w.word), start: w.start - o.clipStart + off, end: w.end - o.clipStart + off }))
    .filter((w) => w.word && w.end > 0 && w.start < dur)
    .map((w) => ({ ...w, word: st.uppercase ? w.word.toUpperCase() : w.word, start: Math.max(0, w.start), end: Math.min(dur, Math.max(w.end, w.start + 0.05)) }));
  if (!words.length) return null;

  const vertical = o.aspect === "9:16";
  const fontSize = Math.round((o.height * st.sizePct) / 100);
  const marginLR = Math.round(o.width * 0.07);
  const maxChars = vertical ? 26 : o.aspect === "1:1" ? 30 : 44;
  // Keep captions clear of the platform UI that overlays the bottom/top of vertical video.
  const marginV = Math.round(o.height * (st.position === "bottom" ? (vertical ? 0.18 : 0.07) : st.position === "top" ? (vertical ? 0.12 : 0.06) : 0));
  const alignment = st.position === "bottom" ? 2 : st.position === "top" ? 8 : 5;
  const outline = Math.round(st.outline * (o.height / 1080) * 10) / 10;

  const primary = assColor(st.color);
  const hi = assColor(st.highlightColor);
  const outlineCol = st.box ? assColor("#000000", 0x66) : assColor("#000000");
  const back = assColor("#000000", st.box ? 0xff : 0x80); // boxed style: no second (shadow) box

  const header =
    `[Script Info]\nScriptType: v4.00+\nPlayResX: ${o.width}\nPlayResY: ${o.height}\nWrapStyle: 0\nScaledBorderAndShadow: yes\n\n` +
    `[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n` +
    `Style: Default,${st.font},${fontSize},${primary},${primary},${outlineCol},${back},-1,0,0,0,100,100,0,0,${st.box ? 3 : 1},${outline},${st.shadow},${alignment},${marginLR},${marginLR},${marginV},1\n\n` +
    `[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;

  const lines: string[] = [];
  for (const page of paginate(words, st.wordsPerLine, maxChars)) {
    if (!st.highlight) {
      lines.push(`Dialogue: 0,${assTime(page.start)},${assTime(Math.max(page.end, page.start + 0.05))},Default,,0,0,0,,${page.words.map((w) => w.word).join(" ")}`);
      continue;
    }
    page.words.forEach((w, i) => {
      const start = i === 0 ? page.start : w.start;
      const next = page.words[i + 1];
      const end = next ? next.start : page.end;
      if (end - start < 0.02) return;
      const text = page.words.map((x, j) => (j === i ? `{\\c${hi}}${x.word}{\\r}` : x.word)).join(" ");
      lines.push(`Dialogue: 0,${assTime(start)},${assTime(end)},Default,,0,0,0,,${text}`);
    });
  }
  return header + lines.join("\n") + "\n";
}
