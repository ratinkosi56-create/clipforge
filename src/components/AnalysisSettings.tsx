"use client";

import { ASPECTS, CAPTION_PRESETS, LENGTHS, type Aspect } from "@/lib/clipper";
import type { AnalysisSettingsInput } from "@/app/actions/clipper";

export const defaultSettings: AnalysisSettingsInput = {
  num_clips: 5, min_seconds: 30, max_seconds: 60, aspect: "9:16", captions: true, caption_style: { preset: "classic" },
};

export function AnalysisSettings({ value, onChange }: { value: AnalysisSettingsInput; onChange: (v: AnalysisSettingsInput) => void }) {
  const set = (p: Partial<AnalysisSettingsInput>) => onChange({ ...value, ...p });
  const lenId = LENGTHS.find((l) => l.min === value.min_seconds && l.max === value.max_seconds)?.id ?? "custom";
  const pill = (active: boolean) => `rounded-xl border px-3 py-2 text-sm transition ${active ? "border-forge-500/60 bg-forge-500/15 text-white" : "border-white/10 text-zinc-400 hover:text-white"}`;

  return (
    <div className="space-y-6">
      <div>
        <label className="label" htmlFor="num">Number of clips: {value.num_clips}</label>
        <input id="num" type="range" min={1} max={10} value={value.num_clips} onChange={(e) => set({ num_clips: Number(e.target.value) })} className="w-full accent-[#ff6a1a]" />
      </div>
      <div>
        <span className="label">Clip length</span>
        <div className="flex flex-wrap gap-2">
          {LENGTHS.map((l) => <button type="button" key={l.id} className={pill(lenId === l.id)} onClick={() => set({ min_seconds: l.min, max_seconds: l.max })}>{l.label} · {l.min}-{l.max}s</button>)}
          <button type="button" className={pill(lenId === "custom")} onClick={() => lenId !== "custom" && set({ min_seconds: 20, max_seconds: 45 })}>Custom</button>
        </div>
        {lenId === "custom" && (
          <div className="mt-3 flex items-center gap-3 text-sm text-zinc-400">
            <input aria-label="Minimum seconds" type="number" min={5} max={170} value={value.min_seconds} onChange={(e) => set({ min_seconds: Number(e.target.value) })} className="input !w-24" /> to
            <input aria-label="Maximum seconds" type="number" min={10} max={180} value={value.max_seconds} onChange={(e) => set({ max_seconds: Number(e.target.value) })} className="input !w-24" /> seconds
          </div>
        )}
      </div>
      <div>
        <span className="label">Format</span>
        <div className="flex flex-wrap gap-2">
          {ASPECTS.map((a) => <button type="button" key={a.id} className={pill(value.aspect === a.id)} onClick={() => set({ aspect: a.id as Aspect })}>{a.label} <span className="text-xs text-zinc-500">{a.hint}</span></button>)}
        </div>
        {value.aspect !== "16:9" && <p className="mt-2 text-xs text-zinc-500">Wide video is cropped to fit (never stretched). The crop follows the main activity automatically; you can adjust it per clip in the editor.</p>}
      </div>
      <div>
        <label className="flex items-center gap-2 text-sm text-zinc-200"><input type="checkbox" checked={value.captions} onChange={(e) => set({ captions: e.target.checked })} className="accent-[#ff6a1a]" /> Burn in automatic captions</label>
        {value.captions && (
          <div className="mt-3 flex flex-wrap gap-2">
            {CAPTION_PRESETS.map((p) => <button type="button" key={p.id} className={pill(value.caption_style.preset === p.id)} onClick={() => set({ caption_style: { preset: p.id } })}>{p.label}</button>)}
          </div>
        )}
      </div>
    </div>
  );
}
