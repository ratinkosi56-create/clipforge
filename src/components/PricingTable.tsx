"use client";

import Link from "next/link";
import { useState } from "react";
import { Check } from "lucide-react";
import { plans } from "@/lib/content";

export function PricingTable() {
  const [annual, setAnnual] = useState(false);
  return (
    <div>
      <div className="mx-auto mb-10 flex w-fit items-center rounded-full border border-white/10 bg-ink-800 p-1 text-sm">
        {["Monthly", "Annual"].map((l) => {
          const active = (l === "Annual") === annual;
          return <button key={l} onClick={() => setAnnual(l === "Annual")} className={`rounded-full px-4 py-1.5 transition ${active ? "bg-forge-500 text-white" : "text-zinc-400 hover:text-white"}`}>{l}{l === "Annual" && <span className="ml-1.5 text-xs opacity-80">save ~20%</span>}</button>;
        })}
      </div>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {plans.map((p) => {
          const price = annual ? Math.round(p.annual / 12) : p.monthly;
          const popular = "popular" in p && p.popular;
          return (
            <div key={p.tier} className={`card relative flex flex-col p-6 ${popular ? "border-forge-500/50 shadow-glow" : ""}`}>
              {popular && <span className="absolute -top-3 left-6 rounded-full bg-forge-500 px-3 py-0.5 text-xs font-medium text-white">Most popular</span>}
              <h3 className="font-display text-xl font-semibold text-white">{p.name}</h3>
              <p className="mt-1 text-sm text-zinc-500">{p.blurb}</p>
              <p className="mt-5"><span className="font-display text-4xl font-semibold text-white">${price}</span><span className="text-sm text-zinc-500"> /mo</span></p>
              {annual && p.annual > 0 && <p className="text-xs text-zinc-500">Billed ${p.annual} yearly</p>}
              <ul className="my-6 flex-1 space-y-2.5 text-sm text-zinc-300">
                {p.features.map((f) => <li key={f} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-forge-400" />{f}</li>)}
              </ul>
              <Link href={p.tier === "free" ? "/signup" : `/signup?plan=${p.tier}`} className={popular ? "btn-primary" : "btn-ghost"}>
                {p.tier === "free" ? "Start free" : `Choose ${p.name}`}
              </Link>
            </div>
          );
        })}
      </div>
      <p className="mt-6 text-center text-xs text-zinc-600">Prices are configurable from the admin dashboard and the plans table.</p>
    </div>
  );
}
