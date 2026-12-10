import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { deleteVideo } from "@/app/actions/clipper";
import { formatBytes, formatDuration, type Aspect } from "@/lib/clipper";
import { ConfirmDelete } from "./ConfirmDelete";
import { ProjectLive } from "./ProjectLive";
import { ReanalyzePanel } from "./ReanalyzePanel";
import { RerenderButton } from "./RerenderButton";
import { StatusBadge } from "./ui";

const ratio: Record<Aspect, string> = { "9:16": "aspect-[9/16]", "16:9": "aspect-video", "1:1": "aspect-square" };

export async function ClipperProject({ projectId, title, projectStatus }: { projectId: string; title: string; projectStatus: string }) {
  const supabase = await createClient();
  const { data: video } = await supabase.from("uploaded_videos").select("*").eq("project_id", projectId).maybeSingle();
  if (!video) return <div className="card p-6 text-sm text-zinc-400">This project has no video. <Link href="/clipper" className="text-forge-400 hover:underline">Upload one</Link>.</div>;

  const [{ data: clips }, { data: tr }] = await Promise.all([
    supabase.from("generated_clips").select("*").eq("project_id", projectId).order("rank"),
    supabase.from("transcripts").select("id, language").eq("video_id", video.id).maybeSingle(),
  ]);
  const paths = (clips ?? []).map((c) => c.storage_path).filter(Boolean) as string[];
  const signed = paths.length ? (await supabase.storage.from("videos").createSignedUrls(paths, 3600)).data ?? [] : [];
  const url = new Map(signed.map((s) => [s.path, s.signedUrl]));
  const active = video.status === "processing" || projectStatus === "processing" || (clips ?? []).some((c) => c.status === "pending" || c.status === "rendering");

  return (
    <>
      <ProjectLive projectId={projectId} initialActive={active} />

      <div className="card mb-6 flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="min-w-0">
          <p className="truncate font-medium text-white">{video.original_name}</p>
          <p className="text-xs text-zinc-500">
            {formatBytes(Number(video.size_bytes ?? 0))}{video.duration_seconds ? ` · ${formatDuration(Number(video.duration_seconds))}` : ""}{video.width ? ` · ${video.width}×${video.height}` : ""}{tr?.language ? ` · ${tr.language}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ConfirmDelete action={deleteVideo} id={video.id} redirectTo="/clipper" label="Delete video" message={`Delete “${title}”, its transcript, all clips and exports? This can't be undone.`} />
        </div>
      </div>

      {video.status === "failed" && (
        <div className="mb-6 rounded-xl border border-red-500/30 bg-red-500/10 p-4">
          <p className="font-medium text-red-300">Processing failed</p>
          <p className="mt-1 text-sm text-red-200/80">{video.error ?? "Something went wrong."} Credits for this run were refunded.</p>
        </div>
      )}

      {video.status !== "processing" && video.status !== "uploading" && (
        <div className="mb-8">
          <ReanalyzePanel videoId={video.id} hasTranscript={Boolean(tr)} initial={{ num_clips: 5, min_seconds: 30, max_seconds: 60, aspect: "9:16", captions: true, caption_style: { preset: "classic" }, ...(video.analysis_settings as object) } as never}
            label={video.status === "failed" || !clips?.length ? "Try again…" : "Find different clips…"} />
        </div>
      )}

      {clips?.length ? (
        <>
          <h2 className="mb-4 font-display text-lg font-semibold text-white">Clips ({clips.length})</h2>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {clips.map((c) => (
              <div key={c.id} className="card overflow-hidden">
                <div className={`relative mx-auto max-h-[420px] bg-black ${ratio[c.aspect_ratio as Aspect]}`}>
                  {c.status === "ready" && c.storage_path && url.get(c.storage_path) ? (
                    <video src={url.get(c.storage_path) ?? undefined} controls playsInline preload="metadata" className="h-full w-full object-contain" />
                  ) : (
                    <div className="grid h-full place-items-center p-4 text-center text-sm text-zinc-400">
                      {c.status === "failed" ? <div><p className="text-red-300">Render failed</p><p className="mt-1 text-xs">{c.error}</p><div className="mt-3"><RerenderButton clipId={c.id} /></div></div>
                        : <div><div className="mx-auto mb-3 h-6 w-6 animate-spin rounded-full border-2 border-forge-500 border-t-transparent" />{c.status === "rendering" ? "Rendering…" : "Waiting to render…"}</div>}
                    </div>
                  )}
                  <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-forge-400">★ {Math.round(Number(c.hook_score ?? 0))}</span>
                </div>
                <div className="p-4">
                  <p className="line-clamp-2 text-sm font-medium text-white">{c.title}</p>
                  <p className="mt-1 text-xs text-zinc-500">
                    {formatDuration(Number(c.start_seconds))}–{formatDuration(Number(c.end_seconds))} · {Math.round(Number(c.end_seconds) - Number(c.start_seconds))}s · {c.aspect_ratio} · <span className="capitalize">{c.category}</span>
                  </p>
                  {c.reason && <p className="mt-2 text-xs leading-relaxed text-zinc-400">{c.reason}</p>}
                  <div className="mt-3 flex gap-2">
                    <Link href={`/projects/${projectId}/clips/${c.id}`} className="btn-ghost !py-1.5 flex-1 text-xs">Edit</Link>
                    {c.status === "ready" && <a href={`/api/clips/${c.id}/download`} className="btn-primary !py-1.5 flex-1 text-xs">Download</a>}
                    {c.status === "ready" && <RerenderButton clipId={c.id} compact />}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : video.status === "ready" ? <p className="text-sm text-zinc-500">No clips yet.</p> : null}
      <div className="mt-4"><StatusBadge status={projectStatus} /></div>
    </>
  );
}
