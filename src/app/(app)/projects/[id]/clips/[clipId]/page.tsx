import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/data";
import { maxResolution, formatDuration, type Aspect } from "@/lib/clipper";
import { ClipEditor } from "@/components/ClipEditor";
import { ExportPanel, type ExportItem } from "@/components/ExportPanel";
import { ProjectLive } from "@/components/ProjectLive";
import { StatusBadge } from "@/components/ui";

export const metadata = { title: "Clip editor" };
const ratio: Record<Aspect, string> = { "9:16": "aspect-[9/16] max-w-[340px]", "16:9": "aspect-video max-w-full", "1:1": "aspect-square max-w-[460px]" };

export default async function ClipPage(props: { params: Promise<{ id: string; clipId: string }> }) {
  const params = await props.params;
  const ok = (s: string) => /^[0-9a-f-]{36}$/i.test(s);
  if (!ok(params.id) || !ok(params.clipId)) notFound();
  const supabase = await createClient();
  const viewer = (await getViewer())!;
  const { data: clip } = await supabase.from("generated_clips").select("*").eq("id", params.clipId).eq("project_id", params.id).maybeSingle();
  if (!clip) notFound();
  const [{ data: video }, { data: exps }] = await Promise.all([
    supabase.from("uploaded_videos").select("duration_seconds").eq("id", clip.source_video_id).maybeSingle(),
    supabase.from("exports").select("id, status, resolution, captions, filename, size_bytes, error").eq("clip_id", clip.id).order("created_at", { ascending: false }).limit(20),
  ]);
  const src = clip.status === "ready" && clip.storage_path ? (await supabase.storage.from("videos").createSignedUrl(clip.storage_path, 3600)).data?.signedUrl : null;
  const busy = clip.status === "pending" || clip.status === "rendering" || (exps ?? []).some((e) => e.status === "queued" || e.status === "rendering");

  return (
    <>
      <ProjectLive projectId={params.id} initialActive={busy} showBanner={false} />
      <Link href={`/projects/${params.id}`} className="text-sm text-zinc-500 hover:text-white">← Back to clips</Link>
      <div className="mb-6 mt-3 flex items-center gap-3">
        <h1 className="font-display text-2xl font-semibold text-white">Edit clip</h1>
        <StatusBadge status={clip.status === "ready" ? "completed" : clip.status === "failed" ? "failed" : "processing"} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
        <div className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          <div className={`mx-auto w-full overflow-hidden rounded-2xl bg-black ${ratio[clip.aspect_ratio as Aspect]}`}>
            {src ? <video key={src} src={src} controls playsInline preload="metadata" className="h-full w-full object-contain" />
              : <div className="grid h-full min-h-[240px] place-items-center p-6 text-center text-sm text-zinc-400">
                  {clip.status === "failed" ? <span className="text-red-300">Render failed: {clip.error}</span> : <span><span className="mx-auto mb-3 block h-6 w-6 animate-spin rounded-full border-2 border-forge-500 border-t-transparent" />Rendering your changes…</span>}
                </div>}
          </div>
          <p className="text-center text-xs text-zinc-500">Preview is 720p. {formatDuration(Number(clip.start_seconds))}–{formatDuration(Number(clip.end_seconds))} of the source{clip.hook_score != null ? ` · score ${Math.round(Number(clip.hook_score))}` : ""}</p>
          {clip.reason && <p className="rounded-xl bg-white/[0.03] p-3 text-xs leading-relaxed text-zinc-400"><b className="text-zinc-300">Why this clip:</b> {clip.reason}</p>}
          <ExportPanel clipId={clip.id} ready={clip.status === "ready"} maxRes={maxResolution(viewer.tier)} exports={(exps ?? []) as ExportItem[]} />
        </div>
        <ClipEditor key={`${clip.id}-${clip.render_version}`} initial={{
          clipId: clip.id, title: clip.title ?? "Untitled clip", start: Number(clip.start_seconds), end: Number(clip.end_seconds), aspect: clip.aspect_ratio,
          captionsEnabled: clip.captions_enabled, captionStyle: clip.caption_style ?? {}, captionWords: clip.caption_words ?? [],
          offsetMs: clip.caption_offset_ms ?? 0, focusX: clip.focus_x == null ? null : Number(clip.focus_x), videoDuration: Number(video?.duration_seconds ?? 0),
        }} />
      </div>
    </>
  );
}
