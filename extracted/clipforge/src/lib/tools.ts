import {
  Scissors, GalleryHorizontal, BookText, MessageSquare, Instagram, Columns, Mic, Image as ImageIcon,
  Download, HelpCircle, type LucideIcon,
} from "lucide-react";

export type ProjectKind =
  | "auto_clipper" | "text_story" | "reddit_story" | "instagram_story"
  | "split_screen" | "quiz" | "timeline" | "voiceover" | "image";

export type Tool = {
  id: string; label: string; href: string; kind: ProjectKind | null; icon: LucideIcon;
  phase: 3 | 4; summary: string; needs: ("openai" | "elevenlabs")[]; infra: string[];
};

export const tools: Tool[] = [
  { id: "clipper", label: "Auto Clipper", href: "/clipper", kind: "auto_clipper", icon: Scissors, phase: 3,
    summary: "Upload or import a long video and get ranked, captioned short clips.",
    needs: ["openai"], infra: ["FFmpeg video worker", "Supabase Storage (bucket 'videos' is in the migration)"] },
  { id: "editor", label: "Timeline Editor", href: "/editor", kind: "timeline", icon: GalleryHorizontal, phase: 3,
    summary: "Multi-track browser editor with trim, split, text, audio and export.",
    needs: [], infra: ["FFmpeg export worker"] },
  { id: "text", label: "Text Stories", href: "/stories/text", kind: "text_story", icon: BookText, phase: 4,
    summary: "Turn a story or script into a narrated, subtitled video.",
    needs: ["openai", "elevenlabs"], infra: ["FFmpeg video worker"] },
  { id: "reddit", label: "Reddit Stories", href: "/stories/reddit", kind: "reddit_story", icon: MessageSquare, phase: 4,
    summary: "Narrated story videos over background footage you are licensed to use.",
    needs: ["openai", "elevenlabs"], infra: ["FFmpeg video worker"] },
  { id: "instagram", label: "Instagram Stories", href: "/stories/instagram", kind: "instagram_story", icon: Instagram, phase: 4,
    summary: "Multi-scene vertical story videos with text, voiceover and transitions.",
    needs: ["elevenlabs"], infra: ["FFmpeg video worker"] },
  { id: "split", label: "Split Screen", href: "/split-screen", kind: "split_screen", icon: Columns, phase: 4,
    summary: "Combine two sources into a vertical split-screen video.",
    needs: [], infra: ["FFmpeg video worker"] },
  { id: "voiceover", label: "AI Voiceover", href: "/voiceover", kind: "voiceover", icon: Mic, phase: 4,
    summary: "Generate narration from a script with licensed voices.",
    needs: ["elevenlabs"], infra: [] },
  { id: "images", label: "AI Image Generator", href: "/images", kind: "image", icon: ImageIcon, phase: 4,
    summary: "Create images from text prompts and save them to projects.",
    needs: ["openai"], infra: [] },
  { id: "downloader", label: "Video Downloader", href: "/downloader", kind: null, icon: Download, phase: 3,
    summary: "Import video you own or have permission to use, from supported sources.",
    needs: [], infra: ["Import worker limited to authorized sources"] },
];

export const kindLabel: Record<ProjectKind, string> = {
  auto_clipper: "Auto Clipper", text_story: "Text Story", reddit_story: "Reddit Story",
  instagram_story: "Instagram Story", split_screen: "Split Screen", quiz: "Quiz Video",
  timeline: "Timeline", voiceover: "Voiceover", image: "Image",
};

export const createOptions: { kind: ProjectKind; label: string; summary: string }[] = [
  { kind: "auto_clipper", label: "Auto Clipper", summary: "Clips from a long video" },
  { kind: "text_story", label: "Text Story", summary: "Narrated story video" },
  { kind: "reddit_story", label: "Reddit Story", summary: "Story over background footage" },
  { kind: "instagram_story", label: "Instagram Story", summary: "Multi-scene vertical story" },
  { kind: "split_screen", label: "Split Screen", summary: "Two sources, one frame" },
  { kind: "quiz", label: "Guess Quiz", summary: "Quiz with countdowns and reveals" },
  { kind: "timeline", label: "Timeline Project", summary: "Edit from scratch" },
];

export const toolHelpIcon = HelpCircle;
