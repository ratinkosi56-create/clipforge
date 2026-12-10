export function LegalPage({ title, sections }: { title: string; sections: [string, string][] }) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-20">
      <h1 className="font-display text-4xl font-semibold text-white">{title}</h1>
      <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-300">
        Starter draft for development. Have a lawyer review and adapt it before launch.
      </p>
      <div className="mt-8 space-y-7">
        {sections.map(([h, p]) => (
          <section key={h}><h2 className="font-display text-xl font-semibold text-white">{h}</h2><p className="mt-2 leading-relaxed text-zinc-400">{p}</p></section>
        ))}
      </div>
    </main>
  );
}
