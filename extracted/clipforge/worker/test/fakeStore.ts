import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Store } from "../src/store.ts";
import type { ClipRow, ExportRow, Job, NewClip, Transcript, VideoRow } from "../src/types.ts";
import { tmp } from "./helpers.ts";

/** In-memory Store with a local directory as the "bucket". Signed URLs are local paths. */
export class FakeStore implements Store {
  bucket = tmp("bucket-");
  jobs: (Job & { status: string; error?: string; retryable?: boolean })[] = [];
  videos = new Map<string, any>(); clips = new Map<string, any>(); exports = new Map<string, any>();
  transcripts = new Map<string, Transcript>(); projects = new Map<string, string>();
  cancelled = new Set<string>(); touches: [string, number, string][] = []; removed: string[] = [];
  private n = 0; id = (p: string) => `${p}-${++this.n}`;

  addJob(j: Partial<Job> & Pick<Job, "type" | "user_id">) {
    const job = { id: this.id("job"), video_id: null, clip_id: null, export_id: null, payload: {}, attempts: 1, max_attempts: 3, priority: 0, status: "queued", ...j } as any;
    this.jobs.push(job); return job as Job;
  }
  async claim(types: string[]) { const j = this.jobs.find((x) => x.status === "queued" && types.includes(x.type)); if (!j) return null; j.status = "running"; return j; }
  async touch(id: string, p: number, s: string) { this.touches.push([id, p, s]); return !this.cancelled.has(id); }
  async complete(id: string) { this.jobs.find((j) => j.id === id)!.status = "succeeded"; }
  async release(id: string) { const j = this.jobs.find((x) => x.id === id); if (!j || j.status !== "running") return false; j.status = "queued"; return true; }
  async sweepAbandonedUploads() { return 0; }
  async fail(id: string, msg: string, retryable: boolean) { const j = this.jobs.find((x) => x.id === id)!; j.error = msg; j.retryable = retryable; j.status = retryable && j.attempts < j.max_attempts ? "queued" : "failed"; return j.status === "queued" ? "retry" : "failed"; }

  async getVideo(id: string) { return this.videos.get(id) ?? null; }
  async updateVideo(id: string, patch: any) { Object.assign(this.videos.get(id), patch); }
  async setProjectStatus(pid: string, s: string) { this.projects.set(pid, s); }
  async refreshProjectStatus(pid: string) {
    const s = [...this.clips.values()].filter((c) => c.project_id === pid).map((c) => c.status);
    this.projects.set(pid, s.some((x) => x === "pending" || x === "rendering") ? "processing" : s.some((x) => x === "ready") ? "completed" : "failed");
  }
  async getTranscript(id: string) { return this.transcripts.get(id) ?? null; }
  async saveTranscript(id: string, _u: string, t: Transcript) { this.transcripts.set(id, t); }
  async replaceClips(video: VideoRow, rows: NewClip[]) {
    for (const [id, c] of this.clips) if (c.source_video_id === video.id) { if (c.storage_path) this.removed.push(c.storage_path); this.clips.delete(id); }
    return rows.map((r) => { const c = { ...r, id: this.id("clip"), storage_path: null, render_version: 0 } as any; this.clips.set(c.id, c); return c as ClipRow; });
  }
  async getClip(id: string) { return this.clips.get(id) ?? null; }
  async updateClip(id: string, patch: any) { Object.assign(this.clips.get(id), patch); }
  async getExport(id: string) { return (this.exports.get(id) as ExportRow) ?? null; }
  async updateExport(id: string, patch: any) { Object.assign(this.exports.get(id), patch); }
  async enqueue(j: any) { return void this.addJob({ ...j }); }
  async signedUrl(path: string) { const p = join(this.bucket, path); if (!existsSync(p)) throw new Error(`no such object ${path}`); return p; }
  async upload(path: string, file: string) { const p = join(this.bucket, path); mkdirSync(dirname(p), { recursive: true }); copyFileSync(file, p); }
  async remove(paths: string[]) { this.removed.push(...paths); for (const p of paths) rmSync(join(this.bucket, p), { force: true }); }
  has(path: string) { return existsSync(join(this.bucket, path)); }
  file(path: string) { return join(this.bucket, path); }
}
