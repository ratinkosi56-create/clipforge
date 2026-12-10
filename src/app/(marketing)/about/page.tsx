export const metadata = { title: "About" };

export default function AboutPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-20">
      <h1 className="font-display text-4xl font-semibold text-white">About ClipForge</h1>
      <div className="mt-6 space-y-4 leading-relaxed text-zinc-400">
        <p>ClipForge helps creators and teams get more out of the video they already make. Long recordings hide short moments worth sharing, and finding them by hand takes hours.</p>
        <p>We combine transcription, AI analysis and a browser-based editor so you can go from a raw recording to captioned clips in one place, with a human always in control of the final cut.</p>
        <p>We build with consent and rights in mind: you import content you own or have permission to use, and voices are only used where the owner has agreed.</p>
      </div>
    </main>
  );
}
