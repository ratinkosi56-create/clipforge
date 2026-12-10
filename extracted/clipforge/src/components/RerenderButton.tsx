"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { rerenderClip } from "@/app/actions/clipper";

export function RerenderButton({ clipId, compact }: { clipId: string; compact?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button className="btn-ghost !py-1.5 text-xs" disabled={pending} title="Render this clip again with its current settings (free)"
      onClick={() => start(async () => { await rerenderClip(clipId); router.refresh(); })}>
      {pending ? "Queuing…" : compact ? "Re-render" : "Try again"}
    </button>
  );
}
