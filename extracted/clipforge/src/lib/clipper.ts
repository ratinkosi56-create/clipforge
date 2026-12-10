// Shared (client + server) constants and helpers for the Auto Clipper.

export const ANALYSIS_CREDITS = 10;   // first analysis: transcription + AI moment selection
export const REANALYZE_CREDITS = 3;   // re-run on an already-transcribed video (AI selection only)

export const MAX_UPLOAD_MB = Number(process.env.NEXT_PUBLIC_MAX_UPLOAD_MB) || 2048;
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

export const VIDEO_TYPES: Record<string, string> = {
  mp4: "video/mp4", m4v: "video/x-m4v", mov: "video/quicktime", webm: "video/webm",
  mkv: "video/x-matroska", avi: "video/x-msvideo", mpeg: "video/mpeg", mpg: "video/mpeg", ts: "video/mp2t",
};
export const ACCEPT = Object.keys(VIDEO_TYPES).map((e) => `.${e}`).join(",");

export const extOf = (name: string) => name.split(".").pop()?.toLowerCase() ?? "";

export function validateFile(name: string, size: number): string | null {
  if (!VIDEO_TYPES[extOf(name)]) return `Unsupported file type. Use one of: ${Object.keys(VIDEO_TYPES).join(", ")}.`;
  if (size <= 0) return "This file is empty.";
  if (size > MAX_UPLOAD_BYTES) return `This file is ${formatBytes(size)}. The limit is ${formatBytes(MAX_UPLOAD_BYTES)}.`;
  return null;
}

export const formatBytes = (n: number) => n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;
export const formatDuration = (s: number) => { const t = Math.round(s); const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60; return h ? `${h}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}` : `${m}:${String(x).padStart(2, "0")}`; };

export type Aspect = "9:16" | "16:9" | "1:1";
export const ASPECTS: { id: Aspect; label: string; hint: string }[] = [
  { id: "9:16", label: "9:16", hint: "TikTok, Reels, Shorts" },
  { id: "1:1", label: "1:1", hint: "Square feeds" },
  { id: "16:9", label: "16:9", hint: "YouTube, landscape" },
];

export type CaptionStyle = {
  preset?: string; font?: string; sizePct?: number; color?: string; highlightColor?: string;
  position?: "top" | "middle" | "bottom"; uppercase?: boolean; highlight?: boolean; wordsPerLine?: number;
};

// Mirrors worker/src/captions.ts PRESETS (the worker is the source of truth for rendering).
export const CAPTION_PRESETS = [
  { id: "classic", label: "Classic", font: "Open Sans", color: "#FFFFFF", highlightColor: "#FFD400", uppercase: false, position: "bottom", highlight: true, sizePct: 4.6, wordsPerLine: 5 },
  { id: "bold-pop", label: "Bold Pop", font: "Montserrat", color: "#FFFFFF", highlightColor: "#FFE600", uppercase: true, position: "middle", highlight: true, sizePct: 6, wordsPerLine: 3 },
  { id: "minimal", label: "Minimal", font: "Inter", color: "#FFFFFF", highlightColor: "#FFFFFF", uppercase: false, position: "bottom", highlight: false, sizePct: 4, wordsPerLine: 6 },
  { id: "neon", label: "Neon", font: "Montserrat", color: "#FFFFFF", highlightColor: "#00F0FF", uppercase: true, position: "bottom", highlight: true, sizePct: 5.4, wordsPerLine: 4 },
  { id: "boxed", label: "Boxed", font: "Roboto", color: "#FFFFFF", highlightColor: "#FFD400", uppercase: false, position: "bottom", highlight: true, sizePct: 4.6, wordsPerLine: 5 },
] as const;
export const FONTS = ["Montserrat", "Inter", "Roboto", "Open Sans", "Poppins"];

export const LENGTHS = [
  { id: "short", label: "Short", min: 15, max: 30 },
  { id: "medium", label: "Medium", min: 30, max: 60 },
  { id: "long", label: "Long", min: 60, max: 90 },
] as const;

export type Word = { word: string; start: number; end: number };

export const RESOLUTIONS = [480, 720, 1080] as const;
/** Highest export resolution per plan tier. */
export const maxResolution = (tier: string): number => (tier === "free" ? 720 : 1080);
export const jobPriority = (tier: string) => (tier === "business" ? 10 : tier === "pro" ? 5 : 0);

export const VIDEO_STATUS_LABEL: Record<string, string> = {
  uploading: "Uploading", uploaded: "Uploaded", processing: "Processing", ready: "Ready", failed: "Failed",
};
