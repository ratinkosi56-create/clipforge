"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { abandonUpload, completeUpload, findResumableUpload, prepareUpload } from "@/app/actions/clipper";
import { startResumableUpload } from "@/lib/uploader";
import { ACCEPT, ANALYSIS_CREDITS, MAX_UPLOAD_MB, formatBytes, formatDuration, validateFile } from "@/lib/clipper";
import { AnalysisSettings, defaultSettings } from "./AnalysisSettings";

type Phase = "idle" | "preparing" | "uploading" | "finishing" | "paused" | "error";

export function UploadPanel({ credits }: { credits: number }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [meta, setMeta] = useState<{ duration: number; w: number; h: number } | null>(null);
  const [settings, setSettings] = useState(defaultSettings);
  const [phase, setPhase] = useState<Phase>("idle");
  const [pct, setPct] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const upload = useRef<{ abort: () => Promise<void> } | null>(null);
  const target = useRef<{ videoId: string; objectPath: string; contentType: string } | null>(null);
  const [resumed, setResumed] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  function pick(f: File | undefined) {
    if (!f) return;
    const err = validateFile(f.name, f.size);
    setError(err); setMeta(null);
    if (err) { setFile(null); setPreviewUrl(null); return; }
    setFile(f); setPreviewUrl(URL.createObjectURL(f));
  }

  async function finish(videoId: string) {
    setPhase("finishing");
    const done = await completeUpload(videoId);
    if (!done.ok) { setError(done.error); setPhase("error"); await abandonUpload(videoId); target.current = null; return; }
    router.push(`/projects/${done.projectId}`);
  }

  /** (Re)start sending bytes for the current target. The server keeps the offset, so this never re-sends finished chunks. */
  async function transfer() {
    const t = target.current; if (!t || !file) return;
    setError(null); setPhase("uploading");
    const supabase = createClient();
    try { upload.current = await startResumableUpload({
      endpoint: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/upload/resumable`,
      anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      getToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
      file, target: { objectPath: t.objectPath, contentType: t.contentType },
      onProgress: (sent, total) => setPct(Math.round((sent / total) * 100)),
      onError: (e) => { setError(`Upload interrupted (${e.message}). Your progress is saved. Resume when your connection is back, even after reloading this page: choose the same file again.`); setPhase("paused"); },
      onSuccess: () => { void finish(t.videoId); },
    }); } catch (e) { setError(`Could not start the upload: ${e instanceof Error ? e.message : e}`); setPhase("paused"); }
  }

  async function start() {
    if (!file) return;
    setError(null); setPhase("preparing"); setPct(0); setResumed(false);
    const prev = await findResumableUpload({ filename: file.name, size: file.size });
    if (prev.ok && prev.found) {
      target.current = { videoId: prev.videoId, objectPath: prev.objectPath, contentType: prev.contentType };
      setResumed(true);
      if (prev.complete) return void (await finish(prev.videoId));
      return void (await transfer());
    }
    const prep = await prepareUpload({ filename: file.name, size: file.size, settings });
    if (!prep.ok) { setError(prep.error); setPhase("error"); return; }
    target.current = { videoId: prep.videoId, objectPath: prep.objectPath, contentType: prep.contentType };
    await transfer();
  }

  async function cancel() {
    await upload.current?.abort().catch(() => {});
    if (target.current) await abandonUpload(target.current.videoId);
    target.current = null; setPhase("idle"); setPct(0); setError(null);
  }

  const busy = phase === "preparing" || phase === "uploading" || phase === "finishing";
  const enough = credits >= ANALYSIS_CREDITS;

  return (
    <div className="card p-6">
      {!file ? (
        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]); }}
          className={`grid cursor-pointer place-items-center rounded-2xl border-2 border-dashed px-6 py-14 text-center transition ${drag ? "border-forge-500 bg-forge-500/10" : "border-white/10 hover:border-white/20"}`}
          onClick={() => input.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && input.current?.click()}>
          <p className="font-display text-lg font-semibold text-white">Drop a video here, or click to browse</p>
          <p className="mt-1.5 text-sm text-zinc-500">MP4, MOV, WebM, MKV and more · up to {formatBytes(MAX_UPLOAD_MB * 1024 * 1024)}</p>
          <input ref={input} type="file" accept={ACCEPT} hidden onChange={(e) => pick(e.target.files?.[0])} />
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-[220px_1fr]">
          <div>
            <video src={previewUrl ?? undefined} muted playsInline preload="metadata" className="aspect-video w-full rounded-xl bg-black object-cover"
              onLoadedMetadata={(e) => { const v = e.currentTarget; setMeta({ duration: v.duration, w: v.videoWidth, h: v.videoHeight }); }}
              onError={() => setMeta(null)} />
            <p className="mt-2 truncate text-sm font-medium text-white" title={file.name}>{file.name}</p>
            <p className="text-xs text-zinc-500">{formatBytes(file.size)}{meta && isFinite(meta.duration) ? ` · ${formatDuration(meta.duration)} · ${meta.w}×${meta.h}` : ""}</p>
            {!busy && <button className="mt-2 text-xs text-zinc-500 underline hover:text-white" onClick={() => { setFile(null); setPreviewUrl(null); setPhase("idle"); setError(null); }}>Choose a different file</button>}
          </div>
          <div className={busy ? "pointer-events-none opacity-50" : ""}><AnalysisSettings value={settings} onChange={setSettings} /></div>
        </div>
      )}

      {busy && (
        <div className="mt-6">
          <div className="flex justify-between text-sm"><span className="text-white">{phase === "preparing" ? "Preparing…" : phase === "finishing" ? "Verifying and queuing analysis…" : resumed ? "Resuming upload" : "Uploading"}</span><span className="text-zinc-400">{phase === "uploading" ? `${pct}%` : ""}</span></div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-forge-500 to-ember-400 transition-all" style={{ width: `${phase === "uploading" ? Math.max(2, pct) : 100}%` }} /></div>
          {phase === "uploading" && <button className="mt-3 text-xs text-zinc-500 underline hover:text-white" onClick={cancel}>Cancel upload</button>}
        </div>
      )}
      {phase === "paused" && (
        <div className="mt-4 flex gap-4">
          <button className="btn-primary" onClick={transfer}>Resume upload ({pct}% sent)</button>
          <button className="text-xs text-zinc-500 underline hover:text-white" onClick={cancel}>Cancel and discard</button>
        </div>
      )}
      {error && <p role="alert" className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}

      {file && !busy && phase !== "paused" && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <p className={`text-sm ${enough ? "text-zinc-400" : "text-red-300"}`}>Analysis costs <b className="text-white">{ANALYSIS_CREDITS} credits</b>. You have {credits}. Credits are refunded if processing fails.</p>
          <button className="btn-primary" disabled={!enough} onClick={start}>Upload &amp; find clips</button>
        </div>
      )}
    </div>
  );
}
