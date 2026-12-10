"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { purgeProjectFiles } from "@/lib/purge";
import { safeRedirect } from "@/lib/redirect";
import { ANALYSIS_CREDITS, REANALYZE_CREDITS, MAX_UPLOAD_BYTES, VIDEO_TYPES, extOf, jobPriority, maxResolution, type Word } from "@/lib/clipper";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });

async function requireUser() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return { supabase, user };
}

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const captionStyle = z.object({
  preset: z.enum(["classic", "bold-pop", "minimal", "neon", "boxed"]).optional(),
  font: z.enum(["Montserrat", "Inter", "Roboto", "Open Sans", "Poppins"]).optional(),
  sizePct: z.number().min(2).max(12).optional(),
  color: hex.optional(), highlightColor: hex.optional(),
  position: z.enum(["top", "middle", "bottom"]).optional(),
  uppercase: z.boolean().optional(), highlight: z.boolean().optional(),
  wordsPerLine: z.number().int().min(1).max(10).optional(),
}).strict();

const settingsSchema = z.object({
  num_clips: z.number().int().min(1).max(10),
  min_seconds: z.number().int().min(5).max(170),
  max_seconds: z.number().int().min(10).max(180),
  aspect: z.enum(["9:16", "16:9", "1:1"]),
  captions: z.boolean(),
  caption_style: captionStyle,
}).refine((s) => s.max_seconds > s.min_seconds, { message: "Maximum length must be longer than the minimum." });
export type AnalysisSettingsInput = z.infer<typeof settingsSchema>;

/** Anti-abuse: a user can have at most this many queued/running jobs at once. */
const MAX_ACTIVE_JOBS = 20;
async function tooBusy(userId: string) {
  const { data } = await adminClient().rpc("active_job_count", { p_user: userId });
  return (data ?? 0) >= MAX_ACTIVE_JOBS;
}

async function tierOf(userId: string) {
  const { data } = await adminClient().from("subscriptions").select("tier").eq("user_id", userId).maybeSingle();
  return (data?.tier as string) ?? "free";
}

// ---------------------------------------------------------------- upload

/** Step 1: validate, check credits, create the project + video record. The browser then uploads straight to Storage. */
export async function prepareUpload(input: { filename: string; size: number; settings: AnalysisSettingsInput }):
  Promise<Result<{ videoId: string; objectPath: string; contentType: string }>> {
  const { supabase, user } = await requireUser();
  const settings = settingsSchema.safeParse(input.settings);
  if (!settings.success) return fail(settings.error.issues[0].message);
  const filename = String(input.filename ?? "").slice(0, 200);
  const ext = extOf(filename);
  if (!VIDEO_TYPES[ext]) return fail("Unsupported file type.");
  if (!Number.isFinite(input.size) || input.size <= 0 || input.size > MAX_UPLOAD_BYTES) return fail("File size is not allowed.");

  const { data: bal } = await supabase.from("credit_balances").select("balance").eq("user_id", user.id).single();
  if ((bal?.balance ?? 0) < ANALYSIS_CREDITS) return fail(`You need ${ANALYSIS_CREDITS} credits to analyse a video. You have ${bal?.balance ?? 0}.`);

  const admin0 = adminClient();
  if (await tooBusy(user.id)) return fail("You have a lot of jobs in progress. Wait for some to finish.");
  const { count: pending } = await admin0.from("uploaded_videos").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("status", "uploading");
  if ((pending ?? 0) >= 5) return fail("You have several unfinished uploads. Resume or cancel them first.");

  const videoId = randomUUID();
  const objectPath = `${user.id}/uploads/${videoId}/source.${ext}`;
  const { data: project, error: pErr } = await supabase.from("projects")
    .insert({ user_id: user.id, kind: "auto_clipper", title: filename.replace(/\.[^.]+$/, "").slice(0, 100) || "Untitled video", status: "draft" })
    .select("id").single();
  if (pErr || !project) return fail("Could not create the project.");

  const { error } = await adminClient().from("uploaded_videos").insert({
    id: videoId, user_id: user.id, project_id: project.id, storage_path: objectPath, original_name: filename,
    size_bytes: input.size, mime_type: VIDEO_TYPES[ext], status: "uploading", analysis_settings: settings.data,
  });
  if (error) { await supabase.from("projects").delete().eq("id", project.id); return fail("Could not register the upload."); }
  return { ok: true, videoId, objectPath, contentType: VIDEO_TYPES[ext] };
}

/** Step 2: after the browser finishes uploading, verify the file really is in Storage and start analysis. */
export async function completeUpload(videoId: string): Promise<Result<{ projectId: string }>> {
  const { supabase } = await requireUser();
  const { data: video } = await supabase.from("uploaded_videos").select("*").eq("id", z.string().uuid().parse(videoId)).maybeSingle();
  if (!video) return fail("Upload not found.");
  if (video.status !== "uploading") return fail("This upload was already completed.");

  const admin = adminClient();
  const dir = video.storage_path.split("/").slice(0, -1).join("/");
  const name = video.storage_path.split("/").pop()!;
  const { data: files } = await admin.storage.from("videos").list(dir);
  const obj = files?.find((f) => f.name === name);
  if (!obj) return fail("The upload did not finish. Please try again.");
  const stored = Number((obj.metadata as { size?: number } | null)?.size ?? 0);
  if (stored && stored !== Number(video.size_bytes)) return fail("The uploaded file is incomplete. Please try again.");

  await admin.from("uploaded_videos").update({ status: "uploaded" }).eq("id", video.id);
  const res = await queueAnalysis(video.user_id, video.id, video.project_id, video.analysis_settings);
  revalidatePath("/clipper"); revalidatePath("/dashboard");
  return res.ok ? { ok: true, projectId: video.project_id } : res;
}

/** Look for an unfinished upload of the same file (same name and size) so it can continue instead of starting over. */
export async function findResumableUpload(input: { filename: string; size: number }):
  Promise<Result<{ found: false } | { found: true; videoId: string; objectPath: string; contentType: string; complete: boolean }>> {
  const { supabase } = await requireUser();
  const { data: v } = await supabase.from("uploaded_videos").select("id, storage_path, mime_type, size_bytes, created_at")
    .eq("status", "uploading").eq("original_name", String(input.filename).slice(0, 200)).eq("size_bytes", input.size)
    .gte("created_at", new Date(Date.now() - 23 * 3600_000).toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!v) return { ok: true, found: false };
  const dir = v.storage_path.split("/").slice(0, -1).join("/"), name = v.storage_path.split("/").pop()!;
  const { data: files } = await adminClient().storage.from("videos").list(dir);
  const obj = files?.find((f) => f.name === name);
  const complete = !!obj && Number((obj.metadata as { size?: number } | null)?.size ?? 0) === Number(v.size_bytes);
  return { ok: true, found: true, videoId: v.id, objectPath: v.storage_path, contentType: v.mime_type ?? "video/mp4", complete };
}

/** The browser calls this if an upload is abandoned or fails, to remove the half-created records. */
export async function abandonUpload(videoId: string): Promise<Result> {
  const { supabase } = await requireUser();
  const { data: video } = await supabase.from("uploaded_videos").select("id, project_id, storage_path, status").eq("id", videoId).maybeSingle();
  if (!video || video.status !== "uploading") return { ok: true };
  const admin = adminClient();
  await admin.storage.from("videos").remove([video.storage_path]);
  await admin.from("projects").delete().eq("id", video.project_id);
  revalidatePath("/clipper");
  return { ok: true };
}

// ---------------------------------------------------------------- analysis

async function queueAnalysis(userId: string, videoId: string, projectId: string, settings: unknown): Promise<Result<{ cost: number }>> {
  const admin = adminClient();
  const parsed = settingsSchema.safeParse(settings);
  if (!parsed.success) return fail("Invalid analysis settings.");

  const { count: active } = await admin.from("processing_jobs").select("id", { count: "exact", head: true })
    .eq("video_id", videoId).eq("type", "analyze_video").in("status", ["queued", "running"]);
  if (active) return fail("This video is already being analysed.");

  const { data: tr } = await admin.from("transcripts").select("id").eq("video_id", videoId).maybeSingle();
  const cost = tr ? REANALYZE_CREDITS : ANALYSIS_CREDITS;
  const spend = await admin.rpc("spend_credits", { p_user: userId, p_amount: cost, p_reason: tr ? "video_reanalysis" : "video_analysis", p_ref: videoId });
  if (spend.error) return fail(spend.error.message.includes("insufficient_credits") ? `Not enough credits (needs ${cost}).` : "Could not charge credits.");

  const tier = await tierOf(userId);
  const { error } = await admin.from("processing_jobs").insert({
    user_id: userId, project_id: projectId, video_id: videoId, type: "analyze_video", priority: jobPriority(tier), credits_charged: cost,
  });
  if (error) { await admin.rpc("grant_credits", { p_user: userId, p_amount: cost, p_reason: "refund_failed_job", p_ref: videoId }); return fail("Could not queue the job."); }

  await admin.from("uploaded_videos").update({ status: "processing", error: null, analysis_settings: parsed.data }).eq("id", videoId);
  await admin.from("projects").update({ status: "processing" }).eq("id", projectId);
  return { ok: true, cost };
}

export async function reanalyzeVideo(videoId: string, settings: AnalysisSettingsInput): Promise<Result<{ cost: number }>> {
  const { supabase, user } = await requireUser();
  const { data: video } = await supabase.from("uploaded_videos").select("id, project_id, status").eq("id", z.string().uuid().parse(videoId)).maybeSingle();
  if (!video) return fail("Video not found.");
  if (!["ready", "failed", "uploaded"].includes(video.status)) return fail("This video can't be analysed right now.");
  const res = await queueAnalysis(user.id, video.id, video.project_id, settings);
  revalidatePath(`/projects/${video.project_id}`);
  return res;
}

export async function deleteVideo(formData: FormData) {
  const videoId = z.string().uuid().parse(formData.get("id"));
  const { supabase } = await requireUser();
  const { data: video } = await supabase.from("uploaded_videos").select("id, project_id, storage_path, thumbnail_path").eq("id", videoId).maybeSingle();
  if (!video) return;
  const admin = adminClient();
  await purgeProjectFiles(admin, video.project_id);
  // Cascades remove the video, transcript, clips, exports and jobs. A running worker notices on its next heartbeat and stops.
  await admin.from("projects").delete().eq("id", video.project_id);
  revalidatePath("/clipper"); revalidatePath("/projects"); revalidatePath("/dashboard");
  if (formData.get("redirect")) redirect(safeRedirect(formData.get("redirect"), "/clipper"));
}

// ---------------------------------------------------------------- clips

async function enqueueRender(admin: ReturnType<typeof adminClient>, userId: string, clip: { id: string; source_video_id: string | null; project_id: string }, version: number) {
  await admin.from("processing_jobs").update({ status: "cancelled" }).eq("clip_id", clip.id).eq("type", "render_clip").in("status", ["queued", "running"]);
  const tier = await tierOf(userId);
  const { error } = await admin.from("processing_jobs").insert({
    user_id: userId, project_id: clip.project_id, video_id: clip.source_video_id, clip_id: clip.id, type: "render_clip", priority: jobPriority(tier), payload: { version },
  });
  return error;
}

export async function renameClip(clipId: string, title: string): Promise<Result> {
  const { supabase } = await requireUser();
  const t = z.string().trim().min(1).max(100).safeParse(title);
  if (!t.success) return fail("Enter a name (up to 100 characters).");
  const { error } = await supabase.from("generated_clips").update({ title: t.data }).eq("id", clipId);
  if (error) return fail("Could not rename the clip.");
  revalidatePath("/projects");
  return { ok: true };
}

const wordSchema = z.object({ word: z.string().max(40), start: z.number(), end: z.number() });
const clipSchema = z.object({
  clipId: z.string().uuid(),
  title: z.string().trim().min(1).max(100),
  start: z.number().min(0), end: z.number().min(0),
  aspect: z.enum(["9:16", "16:9", "1:1"]),
  captionsEnabled: z.boolean(),
  captionStyle,
  captionWords: z.array(wordSchema).max(2500),
  offsetMs: z.number().int().min(-2000).max(2000),
  focusX: z.number().min(0).max(1).nullable(),
});
export type ClipSettingsInput = z.infer<typeof clipSchema>;

/** Save edits (trim, format, captions) and queue a re-render. Everything is validated server-side. */
export async function updateClipSettings(input: ClipSettingsInput): Promise<Result> {
  const { supabase, user } = await requireUser();
  const p = clipSchema.safeParse(input);
  if (!p.success) return fail(p.error.issues[0].message);
  const v = p.data;

  const { data: clip } = await supabase.from("generated_clips").select("*").eq("id", v.clipId).maybeSingle();
  if (!clip) return fail("Clip not found.");
  const { data: video } = await supabase.from("uploaded_videos").select("duration_seconds").eq("id", clip.source_video_id).maybeSingle();
  const maxEnd = Number(video?.duration_seconds ?? 0);
  const start = Math.round(v.start * 100) / 100, end = Math.round(v.end * 100) / 100;
  if (end - start < 3) return fail("A clip must be at least 3 seconds long.");
  if (end - start > 180) return fail("A clip can be at most 3 minutes long.");
  if (maxEnd && end > maxEnd + 0.01) return fail(`The end can't be past the end of the video (${maxEnd.toFixed(1)}s).`);

  let words: Word[] = v.captionWords;
  const rangeChanged = Math.abs(start - Number(clip.start_seconds)) > 0.001 || Math.abs(end - Number(clip.end_seconds)) > 0.001;
  if (rangeChanged) {
    // Rebuild the words for the new range from the transcript, keeping the user's text edits/deletions where ranges overlap.
    const { data: tr } = await adminClient().from("transcripts").select("words").eq("video_id", clip.source_video_id).maybeSingle();
    const all = (tr?.words ?? []) as Word[];
    const prevStart = Number(clip.start_seconds), prevEnd = Number(clip.end_seconds);
    const edited = new Map(v.captionWords.map((w) => [Math.round(w.start * 100), w.word]));
    words = all.filter((w) => w.start >= start - 0.05 && w.end <= end + 0.05).flatMap((w) => {
      const inOld = w.start >= prevStart - 0.05 && w.end <= prevEnd + 0.05;
      const e = edited.get(Math.round(w.start * 100));
      if (inOld && e === undefined) return []; // deleted in the editor
      return [{ ...w, word: e ?? w.word }];
    });
  }

  const version = Number(clip.render_version) + 1;
  const admin = adminClient();
  const { error } = await admin.from("generated_clips").update({
    title: v.title, start_seconds: start, end_seconds: end, aspect_ratio: v.aspect, captions_enabled: v.captionsEnabled,
    caption_style: v.captionStyle, caption_words: words, caption_offset_ms: v.offsetMs, focus_x: v.focusX,
    render_version: version, status: "pending", error: null,
  }).eq("id", clip.id).eq("user_id", user.id);
  if (error) return fail("Could not save your changes.");
  if (await enqueueRender(admin, user.id, clip, version)) return fail("Saved, but the render could not be queued. Try Re-render.");
  await admin.from("projects").update({ status: "processing" }).eq("id", clip.project_id);
  revalidatePath(`/projects/${clip.project_id}`);
  return { ok: true };
}

/** Re-render with the current settings, e.g. after a failure. No credits needed: no AI is involved. */
export async function rerenderClip(clipId: string): Promise<Result> {
  const { supabase, user } = await requireUser();
  const { data: clip } = await supabase.from("generated_clips").select("id, project_id, source_video_id, render_version").eq("id", z.string().uuid().parse(clipId)).maybeSingle();
  if (!clip) return fail("Clip not found.");
  const admin = adminClient();
  const version = Number(clip.render_version) + 1;
  await admin.from("generated_clips").update({ render_version: version, status: "pending", error: null }).eq("id", clip.id);
  if (await enqueueRender(admin, user.id, clip, version)) return fail("Could not queue the render.");
  await admin.from("projects").update({ status: "processing" }).eq("id", clip.project_id);
  revalidatePath(`/projects/${clip.project_id}`);
  return { ok: true };
}

// ---------------------------------------------------------------- exports

export async function requestExport(clipId: string, resolution: number, captions: boolean): Promise<Result<{ exportId: string }>> {
  const { supabase, user } = await requireUser();
  const input = z.object({ clipId: z.string().uuid(), resolution: z.union([z.literal(480), z.literal(720), z.literal(1080)]), captions: z.boolean() }).safeParse({ clipId, resolution, captions });
  if (!input.success) return fail("Invalid export options.");
  const { data: clip } = await supabase.from("generated_clips").select("id, aspect_ratio, status, render_version").eq("id", input.data.clipId).maybeSingle();
  if (!clip) return fail("Clip not found.");
  if (clip.status !== "ready") return fail("Wait for the clip to finish rendering first.");

  if (await tooBusy(user.id)) return fail("You have a lot of jobs in progress. Wait for some to finish.");
  const tier = await tierOf(user.id);
  if (input.data.resolution > maxResolution(tier)) return fail(`${input.data.resolution}p exports need a paid plan.`);

  const admin = adminClient();
  const { data: plan } = await admin.from("plans").select("max_exports_per_month").eq("tier", tier).single();
  if (plan?.max_exports_per_month != null) {
    const month = new Date(); month.setUTCDate(1); month.setUTCHours(0, 0, 0, 0);
    const { count } = await admin.from("exports").select("id", { count: "exact", head: true }).eq("user_id", user.id).gte("created_at", month.toISOString()).neq("status", "failed");
    if ((count ?? 0) >= plan.max_exports_per_month) return fail(`You've used all ${plan.max_exports_per_month} exports on your plan this month.`);
  }

  const { data: ex, error } = await admin.from("exports").insert({
    user_id: user.id, clip_id: clip.id, resolution: input.data.resolution, aspect_ratio: clip.aspect_ratio, captions: input.data.captions,
  }).select("id").single();
  if (error || !ex) return fail("Could not start the export.");
  const { error: jErr } = await admin.from("processing_jobs").insert({ user_id: user.id, type: "export_clip", clip_id: clip.id, export_id: ex.id, priority: jobPriority(tier) });
  if (jErr) { await admin.from("exports").delete().eq("id", ex.id); return fail("Could not queue the export."); }
  return { ok: true, exportId: ex.id };
}
