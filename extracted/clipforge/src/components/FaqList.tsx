"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { faqs } from "@/lib/content";

export function FaqList({ limit }: { limit?: number }) {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div className="divide-y divide-white/[0.07] rounded-2xl border border-white/[0.07] bg-ink-800/50">
      {faqs.slice(0, limit).map((f, i) => (
        <div key={f.q}>
          <button className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
            <span className="font-medium text-white">{f.q}</span>
            <ChevronDown className={`h-4 w-4 shrink-0 text-zinc-400 transition ${open === i ? "rotate-180" : ""}`} />
          </button>
          {open === i && <p className="px-5 pb-5 text-sm leading-relaxed text-zinc-400">{f.a}</p>}
        </div>
      ))}
    </div>
  );
}
