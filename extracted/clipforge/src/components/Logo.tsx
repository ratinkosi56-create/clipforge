import Link from "next/link";

export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2.5">
      <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-forge-400 to-forge-600 shadow-glow">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 4v16M5 12l9-8M5 12l9 8M19 7v10"/></svg>
      </span>
      <span className="font-display text-lg font-semibold tracking-tight text-white">ClipForge</span>
    </Link>
  );
}
