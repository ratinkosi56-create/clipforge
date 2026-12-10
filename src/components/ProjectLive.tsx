"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Status = { videoStatus: string | null; stage: string | null; progress: number; queued: number; clips: string[]; exports: string[]; rendering: number };

/**
 * Polls while work is in flight. The page is only re-fetched when something actually changed, so a playing
 * preview isn't interrupted by constant refreshes. Users can leave and come back: state lives in the database.
 */
export function ProjectLive({ projectId, initialActive, showBanner = true }: { projectId: string; initialActive: boolean; showBanner?: boolean }) {
  const router = useRouter();
  const [s, setS] = useState<Status | null>(null);
  const sig = useRef<string | null>(null);
  const [active, setActive] = useState(initialActive);

  useEffect(() => {
    if (!active) return;
    let stop = false;
    const tick = async () => {
      try {
        const res = await fetch(`/api/projects/${projectId}/status`, { cache: "no-store" });
        if (!res.ok || stop) return;
        const d: Status = await res.json();
        setS(d);
        const next = JSON.stringify([d.videoStatus, d.clips, d.exports]);
        if (sig.current !== null && sig.current !== next) router.refresh();
        sig.current = next;
        const busy = d.videoStatus === "processing" || d.rendering > 0 || d.clips.some((c) => /:(pending|rendering):/.test(c)) || d.exports.some((e) => /:(queued|rendering)$/.test(e));
        if (!busy) setActive(false);
      } catch { /* transient network error: keep polling */ }
    };
    tick();
    const t = setInterval(tick, 2500);
    return () => { stop = true; clearInterval(t); };
  }, [active, projectId, router]);

  if (!showBanner || !active || s?.videoStatus !== "processing") return null;
  return (
    <div className="card mb-6 p-5">
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium text-white">{s.stage ?? "Starting"}…</span>
        <span className="text-zinc-400">{s.progress}%</span>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-gradient-to-r from-forge-500 to-ember-400 transition-all duration-700" style={{ width: `${Math.max(4, s.progress)}%` }} />
      </div>
      <p className="mt-3 text-xs text-zinc-500">You can leave this page. Processing continues in the background and your clips will be here when you return.</p>
    </div>
  );
}
