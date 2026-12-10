import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const params = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) return NextResponse.json({ error: "Bad id" }, { status: 400 });
  if (!supabaseConfigured) return NextResponse.json({ error: "Supabase is not configured" }, { status: 503 });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: ex } = await supabase.from("exports").select("filename, storage_path, status").eq("id", params.id).maybeSingle();
  if (!ex || ex.status !== "ready" || !ex.storage_path) return NextResponse.json({ error: "Export not ready" }, { status: 404 });
  const { data, error } = await supabase.storage.from("videos").createSignedUrl(ex.storage_path, 60, { download: ex.filename ?? "clip.mp4" });
  if (error || !data) return NextResponse.json({ error: "Could not create download link" }, { status: 500 });
  return NextResponse.redirect(data.signedUrl, 302);
}
