import Link from "next/link";
import { features } from "@/lib/content";

export const metadata = { title: "Features" };

export default function FeaturesPage() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-20">
      <h1 className="text-center font-display text-4xl font-semibold text-white">Features</h1>
      <p className="mx-auto mt-3 max-w-xl text-center text-zinc-400">Everything you need to go from raw footage to posted content.</p>
      <div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {features.map((f) => (
          <div key={f.title} className="card p-6">
            <h2 className="font-display text-lg font-semibold text-white">{f.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">{f.body}</p>
          </div>
        ))}
      </div>
      <div className="mt-12 text-center"><Link href="/signup" className="btn-primary px-6 py-3">Get started free</Link></div>
    </main>
  );
}
