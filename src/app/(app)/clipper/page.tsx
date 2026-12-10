import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getViewer, timeAgo } from "@/lib/data";
import { deleteVideo } from "@/app/actions/clipper";
import { formatBytes, formatDuration, VIDEO_STATUS_LABEL } from "@/lib/clipper";
import { integrationStatus } from "@/lib/env";
import { PageHeader, StatusBadge, Empty } from "@/components/ui";
import { UploadPanel } from "@/components/UploadPanel";
import { ConfirmDelete } from "@/components/ConfirmDelete";

export const metadata = { title: "Auto Clipper" };

export default async function Clipper() {
  const viewer = (await getViewer())!;
  const supabase = await createClient();
  const [{ data: videos }, { data: clips }] = await Promise.all([
    supabase.from("uploaded_videos").select("id, project_id, original_name, size_bytes, duration_seconds, status, thumbnail_path, created_at, error").order("created_at", { ascending: false }).limit(50),
    supabase.from("generated_clips").select("source_video_id"),
  ]);
  const counts = new Map<string, number>();
  (clips ?? []).forEach((c) => c.source_video_id && counts.set(c.source_video_id, (counts.get(c.source_video_id) ?? 0) + 1));

  const thumbPaths = (videos ?? []).map((v) => v.thumbnail_path).filter(Boolean) as string[];
  const signed = thumbPaths.length ? (await supabase.storage.from("videos").createSignedUrls(thumbPaths, 3600)).data ?? [] : [];
  const thumbUrl = new Map(signed.map((s) => [s.path, s.signedUrl]));
  const openai = integrationStatus().find((i) => i.id === "openai")!;

  return (
    <>
      <PageHeader title="Auto Clipper" subtitle="Upload a long video. AI transcribes it, finds the best moments and renders captioned clips." />
      {!openai.configured && (
        <div className="mb-6 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
          Heads up: the OpenAI key is not set on this web app. Analysis runs in the separate worker, which needs <code>OPENAI_API_KEY</code> and <code>OPENAI_ANALYSIS_MODEL</code>. If the worker isn&apos;t running or configured, jobs will wait or fail (and credits are refunded). See SETUP.md.
        </div>
      )}
      <UploadPanel credits={viewer.credits} />

      <h2 className="mb-3 mt-10 font-display text-lg font-semibold text-white">Upload history</h2>
      {videos?.length ? (
        <ul className="card divide-y divide-white/[0.06]">
          {videos.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center gap-4 px-4 py-3">
              <Link href={`/projects/${v.project_id}`} className="flex min-w-0 flex-1 items-center gap-4">
                <div className="h-14 w-24 shrink-0 overflow-hidden rounded-lg bg-ink-900">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {v.thumbnail_path && thumbUrl.get(v.thumbnail_path) && <img src={thumbUrl.get(v.thumbnail_path) ?? undefined} alt="" className="h-full w-full object-cover" />}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-white">{v.original_name}</p>
                  <p className="text-xs text-zinc-500">
                    {formatBytes(Number(v.size_bytes ?? 0))}{v.duration_seconds ? ` · ${formatDuration(Number(v.duration_seconds))}` : ""} · {counts.get(v.id) ?? 0} clips · {timeAgo(v.created_at)}
                  </p>
                  {v.status === "failed" && v.error && <p className="mt-0.5 truncate text-xs text-red-300">{v.error}</p>}
                </div>
              </Link>
              <StatusBadge status={v.status === "ready" ? "completed" : v.status === "uploaded" || v.status === "uploading" ? "draft" : v.status} />
              <span className="hidden text-xs text-zinc-600 sm:block">{VIDEO_STATUS_LABEL[v.status]}</span>
              <ConfirmDelete action={deleteVideo} id={v.id} message="Delete this video, its transcript, all clips and exports? This can't be undone." />
            </li>
          ))}
        </ul>
      ) : <Empty title="No uploads yet" body="Your uploaded videos and their processing status will show up here." />}
    </>
  );
}
