import Link from "next/link";
import { Upload, Sparkles, Download, Quote } from "lucide-react";
import { HeroDemo } from "@/components/HeroDemo";
import { PricingTable } from "@/components/PricingTable";
import { FaqList } from "@/components/FaqList";
import { features } from "@/lib/content";

const steps = [
  { icon: Upload, title: "Upload or import", body: "Drop in a long video or import a link you have permission to use." },
  { icon: Sparkles, title: "AI finds the moments", body: "Transcription and analysis rank the hooks and the self-contained ideas." },
  { icon: Download, title: "Review and export", body: "Preview captioned clips, tweak anything, then download in 9:16, 1:1 or 16:9." },
];

const gradients = ["from-forge-600/50", "from-sky-600/40", "from-violet-600/40", "from-emerald-600/40"];
const testimonials = [
  { name: "Sample Creator A", role: "Podcast host", quote: "Demonstration content: this is where a real customer quote will appear." },
  { name: "Sample Creator B", role: "YouTube educator", quote: "Demonstration content: replace with verified testimonials after launch." },
  { name: "Sample Creator C", role: "Agency editor", quote: "Demonstration content: placeholder text, not a real review." },
];

export default function Home() {
  return (
    <main>
      <section className="mx-auto max-w-6xl px-4 pb-10 pt-20 text-center">
        <span className="rounded-full border border-forge-500/30 bg-forge-500/10 px-3 py-1 text-xs font-medium text-forge-400">AI video clipping and creation</span>
        <h1 className="mx-auto mt-6 max-w-3xl font-display text-5xl font-semibold leading-[1.05] tracking-tight text-white md:text-6xl">
          One long video in. <span className="bg-gradient-to-r from-forge-400 to-ember-400 bg-clip-text text-transparent">A week of shorts out.</span>
        </h1>
        <p className="mx-auto mt-5 max-w-xl text-lg text-zinc-400">ClipForge finds the best moments in your footage and turns them into captioned, reframed clips ready to post.</p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link href="/signup" className="btn-primary px-6 py-3">Get started free</Link>
          <a href="#demo" className="btn-ghost px-6 py-3">Watch demo</a>
        </div>
      </section>

      <section id="demo" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-10"><HeroDemo /></section>

      <section className="mx-auto max-w-6xl px-4 py-20">
        <h2 className="text-center font-display text-3xl font-semibold text-white">Everything in one workspace</h2>
        <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {features.map((f) => (
            <div key={f.title} className="card p-6 transition hover:border-forge-500/30">
              <h3 className="font-display text-lg font-semibold text-white">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-zinc-400">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-10">
        <h2 className="text-center font-display text-3xl font-semibold text-white">Example output formats</h2>
        <p className="mt-2 text-center text-sm text-zinc-500">Illustrative layouts, not real generated videos.</p>
        <div className="mt-10 grid grid-cols-2 gap-4 md:grid-cols-4">
          {["Captioned clip", "Reddit story", "Split-screen", "Quiz"].map((t, i) => (
            <div key={t} className={`relative aspect-[9/16] overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b ${gradients[i]} to-ink-900`}>
              <span className="absolute left-3 top-3 rounded-full bg-black/40 px-2 py-0.5 text-[10px] text-zinc-300">Sample</span>
              <span className="absolute inset-x-3 bottom-6 text-center font-display text-base font-bold text-white">{t}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-20">
        <h2 className="text-center font-display text-3xl font-semibold text-white">How it works</h2>
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {steps.map((s, i) => (
            <div key={s.title} className="card p-6">
              <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-forge-500/15 text-forge-400"><s.icon className="h-5 w-5" /></span><span className="text-sm text-zinc-500">Step {i + 1}</span></div>
              <h3 className="mt-4 font-display text-lg font-semibold text-white">{s.title}</h3>
              <p className="mt-2 text-sm text-zinc-400">{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-10">
        <h2 className="mb-10 text-center font-display text-3xl font-semibold text-white">Simple pricing</h2>
        <PricingTable />
      </section>

      <section className="mx-auto max-w-6xl px-4 py-20">
        <h2 className="text-center font-display text-3xl font-semibold text-white">What creators say</h2>
        <p className="mt-2 text-center text-sm text-zinc-500">Demonstration content, not real customers.</p>
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {testimonials.map((t) => (
            <figure key={t.name} className="card p-6">
              <Quote className="h-5 w-5 text-forge-400" />
              <blockquote className="mt-3 text-sm leading-relaxed text-zinc-300">{t.quote}</blockquote>
              <figcaption className="mt-4 text-sm"><span className="text-white">{t.name}</span><span className="text-zinc-500"> · {t.role}</span></figcaption>
            </figure>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-3xl px-4 py-10">
        <h2 className="mb-8 text-center font-display text-3xl font-semibold text-white">Questions</h2>
        <FaqList limit={4} />
        <p className="mt-4 text-center text-sm"><Link href="/faq" className="text-forge-400 hover:underline">See all FAQs →</Link></p>
      </section>
    </main>
  );
}
