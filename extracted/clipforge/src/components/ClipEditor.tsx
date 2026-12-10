"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateClipSettings } from "@/app/actions/clipper";
import { ASPECTS, CAPTION_PRESETS, FONTS, formatDuration, type Aspect, type CaptionStyle, type Word } from "@/lib/clipper";

type Initial = {
  clipId: string; title: string; start: number; end: number; aspect: Aspect; captionsEnabled: boolean;
  captionStyle: CaptionStyle; captionWords: Word[]; offsetMs: number; focusX: number | null; videoDuration: number;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

export function ClipEditor({ initial }: { initial: Initial }) {
  const router = useRouter();
  const [title, setTitle] = useState(initial.title);
  const [start, setStart] = useState(initial.start);
  const [end, setEnd] = useState(initial.end);
  const [aspect, setAspect] = useState(initial.aspect);
  const [captionsEnabled, setCaptionsEnabled] = useState(initial.captionsEnabled);
  const [style, setStyle] = useState<CaptionStyle>(initial.captionStyle);
  const [words, setWords] = useState(initial.captionWords);
  const [offsetMs, setOffsetMs] = useState(initial.offsetMs);
  const [focusX, setFocusX] = useState<number | null>(initial.focusX);
  const [err, setErr] = useState<string | null>(null);
  const [pending, startT] = useTransition();
  const [showWords, setShowWords] = useState(false);

  const preset = CAPTION_PRESETS.find((p) => p.id === (style.preset ?? "classic")) ?? CAPTION_PRESETS[0];
  const eff = { font: style.font ?? preset.font, color: style.color ?? preset.color, highlightColor: style.highlightColor ?? preset.highlightColor,
    position: style.position ?? preset.position, uppercase: style.uppercase ?? preset.uppercase, highlight: style.highlight ?? preset.highlight,
    sizePct: style.sizePct ?? preset.sizePct, wordsPerLine: style.wordsPerLine ?? preset.wordsPerLine };

  const current = useMemo(() => JSON.stringify({ title, start, end, aspect, captionsEnabled, style, words, offsetMs, focusX }), [title, start, end, aspect, captionsEnabled, style, words, offsetMs, focusX]);
  const baseline = useMemo(() => JSON.stringify({ title: initial.title, start: initial.start, end: initial.end, aspect: initial.aspect, captionsEnabled: initial.captionsEnabled, style: initial.captionStyle, words: initial.captionWords, offsetMs: initial.offsetMs, focusX: initial.focusX }), [initial]);
  const dirty = current !== baseline;
  const len = end - start;
  const lenOk = len >= 3 && len <= 180 && end <= initial.videoDuration + 0.01 && start >= 0;

  function save() {
    setErr(null);
    startT(async () => {
      // Style is stored as explicit overrides on top of the chosen preset.
      const r = await updateClipSettings({ clipId: initial.clipId, title, start, end, aspect, captionsEnabled, captionStyle: style as never, captionWords: words, offsetMs, focusX });
      if (!r.ok) return setErr(r.error);
      router.refresh();
    });
  }

  const pill = (a: boolean) => `rounded-xl border px-3 py-1.5 text-sm transition ${a ? "border-forge-500/60 bg-forge-500/15 text-white" : "border-white/10 text-zinc-400 hover:text-white"}`;
  const nudge = (set: (n: number) => void, v: number, d: number) => set(Math.max(0, round1(v + d)));
  const pct = (t: number) => `${Math.min(100, Math.max(0, (t / Math.max(1, initial.videoDuration)) * 100))}%`;

  return (
    <div className="space-y-6">
      <section className="card p-5">
        <label className="label" htmlFor="ctitle">Clip name</label>
        <input id="ctitle" className="input" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
      </section>

      <section className="card p-5">
        <h3 className="font-medium text-white">Trim</h3>
        <div className="relative mt-4 h-3 rounded-full bg-white/10" aria-hidden>
          <div className="absolute inset-y-0 rounded-full bg-forge-500" style={{ left: pct(start), width: `calc(${pct(end)} - ${pct(start)})`, minWidth: 4 }} />
        </div>
        <p className="mt-1 text-xs text-zinc-500">Position within the {formatDuration(initial.videoDuration)} source video</p>
        <div className="mt-4 grid grid-cols-2 gap-4">
          {([["Start", start, setStart], ["End", end, setEnd]] as const).map(([label, v, set]) => (
            <div key={label}>
              <label className="label">{label} (seconds)</label>
              <div className="flex gap-1.5">
                <button type="button" className="btn-ghost !px-2.5" onClick={() => nudge(set, v, -0.5)} aria-label={`${label} earlier`}>−</button>
                <input type="number" step={0.1} min={0} max={initial.videoDuration} value={v} onChange={(e) => set(Number(e.target.value))} className="input text-center" />
                <button type="button" className="btn-ghost !px-2.5" onClick={() => nudge(set, v, 0.5)} aria-label={`${label} later`}>+</button>
              </div>
            </div>
          ))}
        </div>
        <p className={`mt-3 text-sm ${lenOk ? "text-zinc-400" : "text-red-300"}`}>
          Length {len.toFixed(1)}s {lenOk ? "" : "· must be 3-180s and inside the video"}
        </p>
        <p className="mt-1 text-xs text-zinc-500">Captions are rebuilt from the transcript for the new range; your text edits are kept.</p>
      </section>

      <section className="card p-5">
        <h3 className="font-medium text-white">Format</h3>
        <div className="mt-3 flex flex-wrap gap-2">
          {ASPECTS.map((a) => <button key={a.id} type="button" className={pill(aspect === a.id)} onClick={() => setAspect(a.id)}>{a.label} <span className="text-xs text-zinc-500">{a.hint}</span></button>)}
        </div>
        {aspect !== "16:9" && (
          <div className="mt-4">
            <div className="flex items-center justify-between">
              <label className="label !mb-0" htmlFor="focus">Subject position</label>
              <label className="flex items-center gap-2 text-xs text-zinc-400"><input type="checkbox" checked={focusX === null} onChange={(e) => setFocusX(e.target.checked ? null : 0.5)} className="accent-[#ff6a1a]" /> Automatic</label>
            </div>
            <input id="focus" type="range" min={0} max={1} step={0.01} disabled={focusX === null} value={focusX ?? 0.5} onChange={(e) => setFocusX(Number(e.target.value))} className="mt-2 w-full accent-[#ff6a1a] disabled:opacity-40" />
            <div className="flex justify-between text-xs text-zinc-600"><span>Left</span><span>Right</span></div>
            <p className="mt-1 text-xs text-zinc-500">Choose which part of a wide frame stays in the crop. Automatic follows the main activity and can be wrong on busy scenes.</p>
          </div>
        )}
      </section>

      <section className="card p-5">
        <div className="flex items-center justify-between">
          <h3 className="font-medium text-white">Captions</h3>
          <label className="flex items-center gap-2 text-sm text-zinc-300"><input type="checkbox" checked={captionsEnabled} onChange={(e) => setCaptionsEnabled(e.target.checked)} className="accent-[#ff6a1a]" /> Burn in</label>
        </div>
        {captionsEnabled && (
          <div className="mt-4 space-y-5">
            <div className="flex flex-wrap gap-2">
              {CAPTION_PRESETS.map((p) => <button key={p.id} type="button" className={pill(preset.id === p.id)} onClick={() => setStyle({ preset: p.id })}>{p.label}</button>)}
            </div>
            <div className="grid place-items-center rounded-xl bg-gradient-to-br from-ink-700 to-ink-900 py-6">
              <span style={{ fontFamily: `${eff.font}, sans-serif`, color: eff.color, textTransform: eff.uppercase ? "uppercase" : "none", fontWeight: 800, fontSize: 14 + eff.sizePct * 2, textShadow: "0 0 3px #000, 0 0 3px #000, 0 2px 4px #000" }}>
                this is <span style={{ color: eff.highlight ? eff.highlightColor : eff.color }}>how</span> it looks
              </span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label className="label">Font</label>
                <select className="input" value={eff.font} onChange={(e) => setStyle({ ...style, preset: style.preset ?? preset.id, font: e.target.value })}>{FONTS.map((f) => <option key={f}>{f}</option>)}</select></div>
              <div><label className="label">Position</label>
                <select className="input" value={eff.position} onChange={(e) => setStyle({ ...style, preset: style.preset ?? preset.id, position: e.target.value as never })}><option value="top">Top</option><option value="middle">Middle</option><option value="bottom">Bottom</option></select></div>
              <div><label className="label">Size: {eff.sizePct.toFixed(1)}%</label>
                <input type="range" min={2} max={10} step={0.2} value={eff.sizePct} onChange={(e) => setStyle({ ...style, preset: style.preset ?? preset.id, sizePct: Number(e.target.value) })} className="w-full accent-[#ff6a1a]" /></div>
              <div><label className="label">Words per line: {eff.wordsPerLine}</label>
                <input type="range" min={1} max={8} value={eff.wordsPerLine} onChange={(e) => setStyle({ ...style, preset: style.preset ?? preset.id, wordsPerLine: Number(e.target.value) })} className="w-full accent-[#ff6a1a]" /></div>
              <div><label className="label">Text colour</label>
                <input type="color" value={eff.color} onChange={(e) => setStyle({ ...style, preset: style.preset ?? preset.id, color: e.target.value.toUpperCase() })} className="h-10 w-full rounded-lg border border-white/10 bg-ink-900" /></div>
              <div><label className="label">Highlight colour</label>
                <input type="color" value={eff.highlightColor} onChange={(e) => setStyle({ ...style, preset: style.preset ?? preset.id, highlightColor: e.target.value.toUpperCase() })} className="h-10 w-full rounded-lg border border-white/10 bg-ink-900" /></div>
            </div>
            <div className="flex flex-wrap gap-5 text-sm text-zinc-300">
              <label className="flex items-center gap-2"><input type="checkbox" checked={eff.highlight} onChange={(e) => setStyle({ ...style, preset: style.preset ?? preset.id, highlight: e.target.checked })} className="accent-[#ff6a1a]" /> Highlight spoken word</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={eff.uppercase} onChange={(e) => setStyle({ ...style, preset: style.preset ?? preset.id, uppercase: e.target.checked })} className="accent-[#ff6a1a]" /> UPPERCASE</label>
            </div>
            <div>
              <label className="label">Timing shift: {offsetMs > 0 ? "+" : ""}{offsetMs} ms</label>
              <input type="range" min={-1000} max={1000} step={50} value={offsetMs} onChange={(e) => setOffsetMs(Number(e.target.value))} className="w-full accent-[#ff6a1a]" />
              <p className="text-xs text-zinc-500">Positive shows captions later, negative earlier.</p>
            </div>
            <div>
              <button type="button" className="text-sm text-forge-400 hover:underline" onClick={() => setShowWords(!showWords)}>{showWords ? "Hide" : "Edit"} caption text ({words.length} words)</button>
              {showWords && (
                <div className="mt-3 flex max-h-72 flex-wrap gap-1.5 overflow-y-auto rounded-xl bg-ink-900 p-3">
                  {words.map((w, i) => (
                    <span key={`${w.start}-${i}`} className="group relative">
                      <input value={w.word} maxLength={40} size={Math.max(2, w.word.length)} aria-label={`Word at ${w.start.toFixed(1)}s`}
                        onChange={(e) => setWords(words.map((x, j) => (j === i ? { ...x, word: e.target.value } : x)))}
                        className="rounded-md border border-white/10 bg-ink-800 px-1.5 py-1 text-sm text-zinc-100 outline-none focus:border-forge-500/70" />
                      <button type="button" aria-label="Remove word" onClick={() => setWords(words.filter((_, j) => j !== i))}
                        className="absolute -right-1 -top-1 hidden h-4 w-4 rounded-full bg-red-500 text-[10px] leading-4 text-white group-hover:block">×</button>
                    </span>
                  ))}
                  {!words.length && <p className="text-sm text-zinc-500">No words in this range.</p>}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-ink-900/95 p-4 backdrop-blur">
        <p className="text-sm text-zinc-400">{err ? <span className="text-red-300">{err}</span> : dirty ? "Unsaved changes. Saving re-renders the clip (free, no credits)." : "No changes."}</p>
        <button className="btn-primary" disabled={!dirty || pending || !lenOk} onClick={save}>{pending ? "Saving…" : "Save & re-render"}</button>
      </div>
    </div>
  );
}
