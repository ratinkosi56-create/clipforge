"use client";

import Link from "next/link";
import { useState } from "react";
import { Menu, X } from "lucide-react";
import { Logo } from "./Logo";

const links = [
  { href: "/features", label: "Features" },
  { href: "/pricing", label: "Pricing" },
  { href: "/about", label: "About" },
  { href: "/faq", label: "FAQ" },
  { href: "/contact", label: "Contact" },
];

export function MarketingNav() {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-ink-950/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
        <Logo />
        <nav className="hidden items-center gap-7 md:flex">
          {links.map((l) => <Link key={l.href} href={l.href} className="text-sm text-zinc-400 transition hover:text-white">{l.label}</Link>)}
        </nav>
        <div className="hidden items-center gap-3 md:flex">
          <Link href="/login" className="text-sm text-zinc-300 hover:text-white">Log in</Link>
          <Link href="/signup" className="btn-primary !py-2">Get started</Link>
        </div>
        <button className="md:hidden" aria-label="Toggle menu" onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button>
      </div>
      {open && (
        <div className="space-y-1 border-t border-white/[0.06] px-4 py-3 md:hidden">
          {links.map((l) => <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className="block rounded-lg px-3 py-2 text-zinc-300 hover:bg-white/5">{l.label}</Link>)}
          <Link href="/login" className="block rounded-lg px-3 py-2 text-zinc-300 hover:bg-white/5">Log in</Link>
          <Link href="/signup" className="btn-primary mt-2 w-full">Get started</Link>
        </div>
      )}
    </header>
  );
}
