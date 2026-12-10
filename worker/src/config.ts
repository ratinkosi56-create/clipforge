export type Config = {
  supabaseUrl: string;
  serviceKey: string;
  bucket: string;
  openaiKey?: string;
  openaiBase: string;
  transcribeModel: string;
  /** Speech-to-text may use a different, OpenAI-compatible provider (Groq, self-hosted faster-whisper server...). */
  transcribeBase: string;
  transcribeKey?: string;
  /** If the provider returns only segment timings, derive approximate word timings (captions less exact). Off by default. */
  allowEstimatedWords: boolean;
  analysisModel?: string;
  concurrency: number;
  pollMs: number;
  ffmpeg: string;
  ffprobe: string;
  fontsDir?: string;
  maxVideoSeconds: number;
  audioChunkSec: number;
  tmpDir: string;
  workerId: string;
  jobTypes: string[];
  staleSeconds: number;      // a running job with no heartbeat for this long is recovered
  shutdownGraceMs: number;   // on SIGTERM, how long running jobs may finish before being handed back
};

export function loadConfig(env = process.env): Config {
  const need = (k: string) => {
    const v = env[k];
    if (!v) throw new Error(`Missing required environment variable ${k}`);
    return v;
  };
  return {
    supabaseUrl: need("SUPABASE_URL").replace(/\/$/, ""),
    serviceKey: need("SUPABASE_SERVICE_ROLE_KEY"),
    bucket: env.STORAGE_BUCKET || "videos",
    openaiKey: env.OPENAI_API_KEY || undefined,
    openaiBase: (env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, ""),
    // Word-level timestamps are only available with whisper-1 (see SETUP.md for the shutdown notice).
    transcribeModel: env.TRANSCRIBE_MODEL || env.OPENAI_TRANSCRIBE_MODEL || "whisper-1",
    transcribeBase: (env.TRANSCRIBE_BASE_URL || env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, ""),
    transcribeKey: env.TRANSCRIBE_API_KEY || env.OPENAI_API_KEY || undefined,
    allowEstimatedWords: env.TRANSCRIBE_ALLOW_ESTIMATED_WORDS === "true",
    analysisModel: env.OPENAI_ANALYSIS_MODEL || undefined,
    concurrency: Math.max(1, Number(env.WORKER_CONCURRENCY || 1)),
    pollMs: Number(env.WORKER_POLL_MS || 2500),
    ffmpeg: env.FFMPEG_PATH || "ffmpeg",
    ffprobe: env.FFPROBE_PATH || "ffprobe",
    fontsDir: env.CAPTION_FONTS_DIR || undefined,
    maxVideoSeconds: Number(env.MAX_VIDEO_SECONDS || 4 * 3600),
    audioChunkSec: Number(env.AUDIO_CHUNK_SEC || 600),
    tmpDir: env.WORKER_TMP_DIR || "/tmp/clipforge",
    workerId: env.WORKER_ID || `worker-${process.pid}`,
    jobTypes: (env.WORKER_JOB_TYPES || "analyze_video,render_clip,export_clip").split(",").map((s) => s.trim()),
    staleSeconds: Math.max(45, Number(env.WORKER_STALE_SECONDS || 120)),
    shutdownGraceMs: Number(env.WORKER_SHUTDOWN_GRACE_MS || 20_000),
  };
}
