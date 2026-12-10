import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Lightweight status for polling. RLS guarantees users only ever see their own rows. */
export async function GET(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const params = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) return NextResponse.json({ error: "Bad id" }, { status: 400 });
  if (!supabaseConfigured) return NextResponse.json({ error: "Supabase is not configured" }, { status: 503 });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const [video, clips, jobs] = await Promise.all([
    supabase.from("uploaded_videos").select("status, error").eq("project_id", params.id).maybeSingle(),
    supabase.from("generated_clips").select("id, status, render_version").eq("project_id", params.id).order("rank"),
    supabase.from("processing_jobs").select("type, status, progress, stage, clip_id").eq("project_id", params.id).in("status", ["queued", "running"]),
  ]);
  const clipIds = (clips.data ?? []).map((c) => c.id);
  const exps = clipIds.length ? await supabase.from("exports").select("id, status").in("clip_id", clipIds) : { data: [] as { id: string; status: string }[] };
  const analyze = (jobs.data ?? []).find((j) => j.type === "analyze_video");
  const body = {
    videoStatus: video.data?.status ?? null,
    stage: analyze?.stage ?? (analyze ? "Waiting for a worker" : null),
    progress: analyze?.progress ?? 0,
    queued: (jobs.data ?? []).filter((j) => j.status === "queued").length,
    clips: (clips.data ?? []).map((c) => `${c.id}:${c.status}:${c.render_version}`),
    exports: (exps.data ?? []).map((e) => `${e.id}:${e.status}`),
    rendering: (jobs.data ?? []).filter((j) => j.type !== "analyze_video").length,
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}
