"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { Flame } from "lucide-react";

// Illustrative sample so visitors can see the idea. It is not generated from a real video.
const SAMPLE = [
  { t: "0:42", len: "0:38", title: "The mistake everyone makes in week one", score: 96 },
  { t: "6:15", len: "0:52", title: "Why the first 3 seconds decide everything", score: 91 },
  { t: "14:03", len: "0:44", title: "A surprising answer to the audience question", score: 87 },
  { t: "21:30", len: "0:31", title: "The one-line takeaway", score: 82 },
];

export function HeroDemo() {
  const [sel, setSel] = useState(0);
  return (
    <div className="card mx-auto max-w-4xl overflow-hidden p-0 shadow-glow">
      <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-2.5 text-xs text-zinc-500">
        <span>Interactive sample: click a moment</span>
        <span className="rounded-full bg-white/5 px-2 py-0.5">Sample data</span>
      </div>
      <div className="grid gap-0 md:grid-cols-[1fr_220px]">
        <div className="p-4">
          <div className="relative h-14 overflow-hidden rounded-lg bg-ink-900">
            <div className="absolute inset-0 flex items-end gap-[2px] px-1 opacity-40">
              {Array.from({ length: 90 }).map((_, i) => <span key={i} className="flex-1 rounded-sm bg-zinc-500" style={{ height: `${20 + ((i * 37) % 70)}%` }} />)}
            </div>
            {[6, 28, 55, 80].map((left, i) => (
              <motion.button key={i} onClick={() => setSel(i)} animate={{ opacity: sel === i ? 1 : 0.55 }}
                className={`absolute top-1 bottom-1 w-[12%] rounded-md border ${sel === i ? "border-forge-400 bg-forge-500/40" : "border-white/20 bg-white/10"}`}
                style={{ left: `${left}%` }} aria-label={`Select clip ${i + 1}`} />
            ))}
          </div>
          <ul className="mt-4 space-y-2">
            {SAMPLE.map((c, i) => (
              <li key={c.title}>
                <button onClick={() => setSel(i)} className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition ${sel === i ? "border-forge-500/50 bg-forge-500/10" : "border-white/[0.06] hover:bg-white/[0.03]"}`}>
                  <span className="grid h-8 w-8 place-items-center rounded-lg bg-ink-900 text-xs text-zinc-400">{i + 1}</span>
                  <span className="flex-1 text-sm text-zinc-200">{c.title}</span>
                  <span className="hidden text-xs text-zinc-500 sm:block">{c.t} · {c.len}</span>
                  <span className="flex items-center gap-1 text-xs font-medium text-forge-400"><Flame className="h-3.5 w-3.5" />{c.score}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="hidden border-l border-white/[0.06] p-4 md:block">
          <motion.div key={sel} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
            className="relative mx-auto aspect-[9/16] w-full max-w-[150px] overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-forge-600/40 via-ink-700 to-ink-900">
            <div className="absolute inset-x-2 bottom-8 text-center font-display text-sm font-bold leading-tight text-white">
              {SAMPLE[sel].title.split(" ").slice(0, 4).join(" ")} <span className="text-ember-400">{SAMPLE[sel].title.split(" ").slice(4, 6).join(" ")}</span>
            </div>
          </motion.div>
          <p className="mt-3 text-center text-xs text-zinc-500">9:16 preview with captions</p>
        </div>
      </div>
    </div>
  );
}
