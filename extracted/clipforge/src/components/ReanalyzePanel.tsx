"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { reanalyzeVideo, type AnalysisSettingsInput } from "@/app/actions/clipper";
import { ANALYSIS_CREDITS, REANALYZE_CREDITS } from "@/lib/clipper";
import { AnalysisSettings } from "./AnalysisSettings";

export function ReanalyzePanel({ videoId, initial, hasTranscript, label }: { videoId: string; initial: AnalysisSettingsInput; hasTranscript: boolean; label: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [s, setS] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const cost = hasTranscript ? REANALYZE_CREDITS : ANALYSIS_CREDITS;

  return (
    <div>
      <button className="btn-ghost !py-1.5 text-sm" onClick={() => setOpen(!open)}>{label}</button>
      {open && (
        <div className="card mt-3 p-5">
          <AnalysisSettings value={s} onChange={setS} />
          <p className="mt-4 text-xs text-zinc-500">
            {hasTranscript ? `The transcript is reused, so this costs ${cost} credits.` : `This costs ${cost} credits.`} It replaces the current clips, including any edits you made to them.
          </p>
          {err && <p role="alert" className="mt-3 text-sm text-red-300">{err}</p>}
          <button className="btn-primary mt-4" disabled={pending} onClick={() => start(async () => {
            const r = await reanalyzeVideo(videoId, s);
            if (!r.ok) return setErr(r.error);
            setOpen(false); router.refresh();
          })}>{pending ? "Starting…" : `Find clips (${cost} credits)`}</button>
        </div>
      )}
    </div>
  );
}
