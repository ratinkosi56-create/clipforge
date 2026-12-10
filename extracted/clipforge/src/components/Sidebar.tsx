"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  LayoutDashboard, Clapperboard, FolderOpen, AudioLines, LayoutTemplate, CreditCard,
  Settings, LifeBuoy, Menu, X, LogOut, type LucideIcon,
} from "lucide-react";
import { Logo } from "./Logo";
import { tools } from "@/lib/tools";
import { signOut } from "@/app/auth/actions";

type Item = { href: string; label: string; icon: LucideIcon };
const t = (id: string): Item => { const x = tools.find((y) => y.id === id)!; return { href: x.href, label: x.label, icon: x.icon }; };

const groups: { title?: string; items: Item[] }[] = [
  { items: [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/create", label: "Create Video", icon: Clapperboard },
  ] },
  { title: "Tools", items: [t("clipper"), t("editor"), t("text"), t("reddit"), t("instagram"), t("split"), t("voiceover"), t("images"), t("downloader")] },
  { title: "Library", items: [
    { href: "/projects", label: "My Projects", icon: FolderOpen },
    { href: "/voices", label: "My Voices", icon: AudioLines },
    { href: "/templates", label: "Templates", icon: LayoutTemplate },
  ] },
  { title: "Account", items: [
    { href: "/billing", label: "Billing", icon: CreditCard },
    { href: "/settings", label: "Settings", icon: Settings },
    { href: "/help", label: "Help & Support", icon: LifeBuoy },
  ] },
];

export function Sidebar({ name, tier, credits }: { name: string; tier: string; credits: number }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);

  const nav = (
    <div className="flex h-full flex-col">
      <div className="px-5 py-5"><Logo href="/dashboard" /></div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        {groups.map((g, i) => (
          <div key={i}>
            {g.title && <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-600">{g.title}</p>}
            <ul className="space-y-0.5">
              {g.items.map((it) => {
                const active = path === it.href || path.startsWith(it.href + "/");
                return (
                  <li key={it.href}>
                    <Link href={it.href} onClick={() => setOpen(false)}
                      className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition ${active ? "bg-forge-500/15 text-forge-400" : "text-zinc-400 hover:bg-white/5 hover:text-white"}`}>
                      <it.icon className="h-4 w-4" />{it.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-white/[0.06] p-3">
        <div className="rounded-xl bg-white/[0.03] p-3">
          <p className="truncate text-sm font-medium text-white">{name}</p>
          <p className="mt-0.5 text-xs text-zinc-500"><span className="capitalize">{tier}</span> plan · {credits} credits</p>
        </div>
        <form action={signOut}>
          <button className="mt-2 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-zinc-500 hover:bg-white/5 hover:text-white"><LogOut className="h-4 w-4" />Log out</button>
        </form>
      </div>
    </div>
  );

  return (
    <>
      <div className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-white/[0.06] bg-ink-950/90 px-4 backdrop-blur lg:hidden">
        <Logo href="/dashboard" />
        <button aria-label="Open menu" onClick={() => setOpen(true)}><Menu /></button>
      </div>
      <aside className="fixed inset-y-0 left-0 hidden w-64 border-r border-white/[0.06] bg-ink-900/80 lg:block">{nav}</aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-ink-900">
            <button aria-label="Close menu" className="absolute right-3 top-4" onClick={() => setOpen(false)}><X /></button>
            {nav}
          </aside>
        </div>
      )}
    </>
  );
}
