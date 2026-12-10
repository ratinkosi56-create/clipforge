import type { ClipRow, ExportRow, Job, NewClip, Transcript, VideoRow } from "./types.ts";

/** Everything the jobs need from the outside world. Real implementation: supabaseStore.ts. */
export interface Store {
  claim(types: string[]): Promise<Job | null>;
  /** Heartbeat + progress. Resolves false when the job was deleted or cancelled. */
  touch(jobId: string, progress: number, stage: string): Promise<boolean>;
  complete(jobId: string): Promise<void>;
  fail(jobId: string, message: string, retryable: boolean): Promise<string>;
  /** Hand a running job back to the queue immediately (graceful shutdown). No attempt is consumed. */
  release(jobId: string): Promise<boolean>;
  /** Remove uploads that never finished (browser closed, never resumed): storage object + records. Returns how many. */
  sweepAbandonedUploads(olderThanHours: number): Promise<number>;

  getVideo(id: string): Promise<VideoRow | null>;
  updateVideo(id: string, patch: Record<string, unknown>): Promise<void>;
  setProjectStatus(projectId: string, status: "draft" | "processing" | "completed" | "failed"): Promise<void>;
  /** completed when no clip is pending/rendering and at least one is ready; failed when all failed. */
  refreshProjectStatus(projectId: string): Promise<void>;

  getTranscript(videoId: string): Promise<Transcript | null>;
  saveTranscript(videoId: string, userId: string, t: Transcript, model: string): Promise<void>;

  /** Replace all clips of a video (and remove the old clips' and exports' files). Returns the new rows. */
  replaceClips(video: VideoRow, clips: NewClip[]): Promise<ClipRow[]>;
  getClip(id: string): Promise<ClipRow | null>;
  updateClip(id: string, patch: Record<string, unknown>): Promise<void>;
  getExport(id: string): Promise<ExportRow | null>;
  updateExport(id: string, patch: Record<string, unknown>): Promise<void>;

  enqueue(job: { user_id: string; type: Job["type"]; video_id?: string; clip_id?: string; export_id?: string; priority: number; payload?: object }): Promise<void>;

  signedUrl(path: string, ttlSec: number): Promise<string>;
  upload(path: string, localFile: string, contentType: string): Promise<void>;
  remove(paths: string[]): Promise<void>;
}
