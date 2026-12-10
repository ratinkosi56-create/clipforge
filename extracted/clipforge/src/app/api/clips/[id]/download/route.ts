import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Authenticated download of the clip's current rendered file via a short-lived signed URL. */
export async function GET(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const params = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) return NextResponse.json({ error: "Bad id" }, { status: 400 });
  if (!supabaseConfigured) return NextResponse.json({ error: "Supabase is not configured" }, { status: 503 });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: clip } = await supabase.from("generated_clips").select("title, storage_path, status").eq("id", params.id).maybeSingle();
  if (!clip || clip.status !== "ready" || !clip.storage_path) return NextResponse.json({ error: "Clip not ready" }, { status: 404 });
  const name = `${(clip.title ?? "clip").replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 60) || "clip"}.mp4`;
  const { data, error } = await supabase.storage.from("videos").createSignedUrl(clip.storage_path, 60, { download: name });
  if (error || !data) return NextResponse.json({ error: "Could not create download link" }, { status: 500 });
  return NextResponse.redirect(data.signedUrl, 302);
}
