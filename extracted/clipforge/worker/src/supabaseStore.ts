import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import type { Config } from "./config.ts";
import type { Store } from "./store.ts";
import type { ClipRow, ExportRow, Job } from "./types.ts";

export function supabaseStore(cfg: Config): Store {
  const sb = createClient(cfg.supabaseUrl, cfg.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const bucket = () => sb.storage.from(cfg.bucket);
  const ok = <T extends { error: any }>(r: T, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };

  return {
    async claim(types) {
      const { data, error } = await sb.rpc("claim_job", { p_worker: cfg.workerId, p_types: types, p_stale_seconds: cfg.staleSeconds });
      if (error) throw new Error(`claim_job: ${error.message}`);
      return ((Array.isArray(data) ? data[0] : data) as Job | undefined) ?? null;
    },
    async touch(id, progress, stage) {
      const { data, error } = await sb.rpc("touch_job", { p_id: id, p_progress: Math.round(progress), p_stage: stage, p_worker: cfg.workerId });
      if (error) throw new Error(`touch_job: ${error.message}`);
      return data === true;
    },
    async complete(id) { ok(await sb.rpc("complete_job", { p_id: id, p_worker: cfg.workerId }), "complete_job"); },
    async fail(id, message, retryable) {
      const { data, error } = await sb.rpc("fail_job", { p_id: id, p_error: message.slice(0, 1000), p_retryable: retryable, p_worker: cfg.workerId });
      if (error) throw new Error(`fail_job: ${error.message}`);
      return String(data);
    },

    async release(id) {
      const { data, error } = await sb.rpc("release_job", { p_id: id, p_worker: cfg.workerId });
      if (error) throw new Error(`release_job: ${error.message}`);
      return data === true;
    },
    async sweepAbandonedUploads(hours) {
      const cutoff = new Date(Date.now() - hours * 3600_000).toISOString();
      const { data } = ok(await sb.from("uploaded_videos").select("id, project_id, storage_path").eq("status", "uploading").lt("created_at", cutoff).limit(50), "sweepAbandonedUploads");
      for (const v of data ?? []) {
        await bucket().remove([v.storage_path]);
        await sb.from("projects").delete().eq("id", v.project_id); // cascades to the video record
      }
      return data?.length ?? 0;
    },

    async getVideo(id) {
      const { data } = ok(await sb.from("uploaded_videos").select("*").eq("id", id).maybeSingle(), "getVideo");
      return data;
    },
    async updateVideo(id, patch) { ok(await sb.from("uploaded_videos").update(patch).eq("id", id), "updateVideo"); },
    async setProjectStatus(projectId, status) { ok(await sb.from("projects").update({ status }).eq("id", projectId), "setProjectStatus"); },
    async refreshProjectStatus(projectId) {
      const { data } = ok(await sb.from("generated_clips").select("status").eq("project_id", projectId), "refreshProjectStatus");
      const s = (data ?? []).map((r: any) => r.status as string);
      const status = s.some((x) => x === "pending" || x === "rendering") ? "processing" : s.some((x) => x === "ready") ? "completed" : "failed";
      if (s.length) await sb.from("projects").update({ status }).eq("id", projectId);
    },

    async getTranscript(videoId) {
      const { data } = ok(await sb.from("transcripts").select("*").eq("video_id", videoId).maybeSingle(), "getTranscript");
      return data ? { language: data.language, duration: Number(data.duration_seconds ?? 0), text: data.full_text, words: data.words, segments: data.segments } : null;
    },
    async saveTranscript(videoId, userId, t, model) {
      ok(await sb.from("transcripts").upsert({
        video_id: videoId, user_id: userId, language: t.language, duration_seconds: t.duration, full_text: t.text,
        segments: t.segments, words: t.words, model,
      }, { onConflict: "video_id" }), "saveTranscript");
    },

    async replaceClips(video, clips) {
      const old = ok(await sb.from("generated_clips").select("id, storage_path").eq("source_video_id", video.id), "old clips").data ?? [];
      if (old.length) {
        const ids = old.map((c: any) => c.id);
        const ex = ok(await sb.from("exports").select("storage_path").in("clip_id", ids), "old exports").data ?? [];
        const paths = [...old.map((c: any) => c.storage_path), ...ex.map((e: any) => e.storage_path)].filter(Boolean);
        if (paths.length) await bucket().remove(paths);
        ok(await sb.from("generated_clips").delete().in("id", ids), "delete old clips");
      }
      if (!clips.length) return [];
      const { data } = ok(await sb.from("generated_clips").insert(clips).select("*"), "insert clips");
      return (data ?? []) as ClipRow[];
    },
    async getClip(id) { return ok(await sb.from("generated_clips").select("*").eq("id", id).maybeSingle(), "getClip").data; },
    async updateClip(id, patch) { ok(await sb.from("generated_clips").update(patch).eq("id", id), "updateClip"); },
    async getExport(id): Promise<ExportRow | null> { return ok(await sb.from("exports").select("*").eq("id", id).maybeSingle(), "getExport").data; },
    async updateExport(id, patch) { ok(await sb.from("exports").update(patch).eq("id", id), "updateExport"); },

    async enqueue(job) { ok(await sb.from("processing_jobs").insert({ payload: {}, ...job }), "enqueue"); },

    async signedUrl(path, ttl) {
      const { data, error } = await bucket().createSignedUrl(path, ttl);
      if (error || !data) throw new Error(`signedUrl(${path}): ${error?.message ?? "no url"}`);
      return data.signedUrl;
    },
    async upload(path, file, contentType) {
      ok(await bucket().upload(path, readFileSync(file), { contentType, upsert: true }), `upload ${path}`);
    },
    async remove(paths) { if (paths.length) await bucket().remove(paths); },
  };
}
