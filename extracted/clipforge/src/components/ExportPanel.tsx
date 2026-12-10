"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { requestExport } from "@/app/actions/clipper";
import { RESOLUTIONS, formatBytes } from "@/lib/clipper";
import { StatusBadge } from "./ui";

export type ExportItem = { id: string; status: string; resolution: number; captions: boolean; filename: string | null; size_bytes: number | null; error: string | null };

export function ExportPanel({ clipId, ready, maxRes, exports }: { clipId: string; ready: boolean; maxRes: number; exports: ExportItem[] }) {
  const router = useRouter();
  const [res, setRes] = useState<number>(Math.min(720, maxRes));
  const [captions, setCaptions] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="card p-5">
      <h3 className="font-medium text-white">Download</h3>
      <div className="mt-3 flex flex-wrap items-end gap-4">
        <div>
          <label className="label" htmlFor="res">Resolution</label>
          <select id="res" className="input !w-40" value={res} onChange={(e) => setRes(Number(e.target.value))}>
            {RESOLUTIONS.map((r) => <option key={r} value={r} disabled={r > maxRes}>{r}p{r > maxRes ? " (paid plans)" : ""}</option>)}
          </select>
        </div>
        <label className="flex items-center gap-2 pb-2.5 text-sm text-zinc-300"><input type="checkbox" checked={captions} onChange={(e) => setCaptions(e.target.checked)} className="accent-[#ff6a1a]" /> With captions</label>
        <button className="btn-primary" disabled={!ready || pending} onClick={() => start(async () => {
          setErr(null); const r = await requestExport(clipId, res, captions);
          if (!r.ok) return setErr(r.error); router.refresh();
        })}>{pending ? "Starting…" : "Export MP4"}</button>
      </div>
      {!ready && <p className="mt-2 text-xs text-zinc-500">Available once the clip has finished rendering.</p>}
      {err && <p role="alert" className="mt-3 text-sm text-red-300">{err}</p>}

      {exports.length > 0 && (
        <ul className="mt-5 divide-y divide-white/[0.06] rounded-xl border border-white/[0.06]">
          {exports.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
              <span className="min-w-0 truncate text-zinc-300">{e.resolution}p · {e.captions ? "captions" : "no captions"}{e.size_bytes ? ` · ${formatBytes(Number(e.size_bytes))}` : ""}{e.error ? <span className="ml-2 text-red-300">{e.error}</span> : null}</span>
              <span className="flex shrink-0 items-center gap-2">
                <StatusBadge status={e.status === "ready" ? "completed" : e.status === "queued" ? "draft" : e.status === "rendering" ? "processing" : "failed"} />
                {e.status === "ready" && <a className="btn-ghost !px-3 !py-1 text-xs" href={`/api/exports/${e.id}/download`}>Download</a>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
