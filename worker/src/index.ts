import { loadConfig } from "./config.ts";
import { runJob } from "./jobs.ts";
import { supabaseStore } from "./supabaseStore.ts";

const cfg = loadConfig();
const store = supabaseStore(cfg);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let stopping = false;
/** jobId -> promise of the running job, so shutdown can wait for / hand back exactly these. */
const active = new Map<string, Promise<unknown>>();

if (!cfg.openaiKey) console.warn("WARNING: OPENAI_API_KEY is not set. Clip selection will fail (and refund credits).");
if (!cfg.transcribeKey) console.warn("WARNING: no transcription key (TRANSCRIBE_API_KEY or OPENAI_API_KEY). analyze_video jobs will fail (and refund credits).");
if (!cfg.analysisModel) console.warn("WARNING: OPENAI_ANALYSIS_MODEL is not set. analyze_video jobs will fail (and refund credits).");
if (cfg.transcribeModel === "whisper-1" && cfg.transcribeBase.includes("api.openai.com"))
  console.warn("NOTICE: OpenAI has announced whisper-1 will shut down on 2027-02-26. Set TRANSCRIBE_BASE_URL/TRANSCRIBE_MODEL to a supported word-timestamp provider before then (see SETUP.md).");
console.log(`ClipForge worker ${cfg.workerId} started: concurrency=${cfg.concurrency} types=${cfg.jobTypes.join(",")} stale=${cfg.staleSeconds}s`);

async function slot(n: number) {
  while (!stopping) {
    try {
      const job = await store.claim(cfg.jobTypes);
      if (!job) { await sleep(cfg.pollMs); continue; }
      if (stopping) { await store.release(job.id); break; }          // claimed in the instant we were told to stop
      const p = runJob(cfg, store, job);
      active.set(job.id, p);
      try { await p; } finally { active.delete(job.id); }
    } catch (e) {
      console.error(`slot ${n}:`, e instanceof Error ? e.message : e);
      await sleep(Math.min(30_000, cfg.pollMs * 4));
    }
  }
}

// Housekeeping: abandoned uploads (> 24 h, the tus expiry) are removed so they don't hold storage forever.
async function housekeeping() {
  while (!stopping) {
    try { const n = await store.sweepAbandonedUploads(24); if (n) console.log(`removed ${n} abandoned upload(s)`); } catch (e) { console.error("housekeeping:", e instanceof Error ? e.message : e); }
    await sleep(10 * 60_000);
  }
}

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    if (stopping) process.exit(1);
    stopping = true;
    console.log(`${sig}: letting ${active.size} running job(s) finish for up to ${Math.round(cfg.shutdownGraceMs / 1000)}s…`);
    await Promise.race([Promise.allSettled([...active.values()]), sleep(cfg.shutdownGraceMs)]);
    // Whatever is still running goes straight back to the queue so another worker (or this one after restart) resumes it at once.
    for (const id of active.keys()) {
      try { console.log(`releasing job ${id}: ${await store.release(id)}`); } catch (e) { console.error(`release ${id} failed (stale-lock recovery will handle it):`, e instanceof Error ? e.message : e); }
    }
    process.exit(0);
  });
}

void housekeeping();
await Promise.all(Array.from({ length: cfg.concurrency }, (_, i) => slot(i + 1)));
