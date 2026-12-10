export type Word = { word: string; start: number; end: number };
export type Segment = { start: number; end: number; text: string };
export type Transcript = { language: string | null; duration: number; text: string; words: Word[]; segments: Segment[] };

export type Aspect = "9:16" | "16:9" | "1:1";
export type Resolution = 480 | 720 | 1080;

export type CaptionStyle = {
  preset?: string;
  font?: string;
  sizePct?: number;        // font size as % of output height
  color?: string;          // #RRGGBB
  highlightColor?: string; // #RRGGBB
  position?: "top" | "middle" | "bottom";
  uppercase?: boolean;
  highlight?: boolean;
  wordsPerLine?: number;
};

export type AnalysisSettings = {
  num_clips?: number;
  min_seconds?: number;
  max_seconds?: number;
  aspect?: Aspect;
  captions?: boolean;
  caption_style?: CaptionStyle;
  quality?: Resolution;
};

export type Job = {
  id: string; user_id: string; type: "analyze_video" | "render_clip" | "export_clip";
  video_id: string | null; clip_id: string | null; export_id: string | null;
  payload: Record<string, unknown>; attempts: number; max_attempts: number; priority: number;
};

export type VideoRow = {
  id: string; user_id: string; project_id: string | null; storage_path: string;
  duration_seconds: number | null; width: number | null; height: number | null;
  analysis_settings: AnalysisSettings;
};

export type ClipRow = {
  id: string; user_id: string; project_id: string; source_video_id: string | null;
  start_seconds: number; end_seconds: number; title: string | null;
  aspect_ratio: Aspect; captions_enabled: boolean; caption_style: CaptionStyle;
  caption_words: Word[] | null; caption_offset_ms: number; focus_x: number | null;
  render_version: number; storage_path: string | null;
};

export type NewClip = Omit<ClipRow, "id" | "storage_path" | "render_version"> & {
  hook_score: number; rank: number; reason: string; category: string; status: "pending";
};

export type ExportRow = {
  id: string; user_id: string; clip_id: string; resolution: Resolution; aspect_ratio: Aspect; captions: boolean;
};
