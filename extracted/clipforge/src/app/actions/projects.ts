"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { purgeProjectFiles } from "@/lib/purge";

const kinds = ["auto_clipper","text_story","reddit_story","instagram_story","split_screen","quiz","timeline","voiceover","image"] as const;

async function requireUser() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return { supabase, user };
}

export async function createProject(formData: FormData) {
  const kind = z.enum(kinds).parse(formData.get("kind"));
  // Auto Clipper projects are created by uploading a video.
  if (kind === "auto_clipper") redirect("/clipper");
  const { supabase, user } = await requireUser();
  const { data, error } = await supabase.from("projects")
    .insert({ user_id: user.id, kind, title: "Untitled project" }).select("id").single();
  if (error || !data) throw new Error("Could not create project");
  redirect(`/projects/${data.id}`);
}

export async function deleteProject(formData: FormData) {
  const id = z.string().uuid().parse(formData.get("id"));
  const { supabase } = await requireUser();
  // Ownership is verified through RLS; the delete itself is server-side because users have no DELETE privilege
  // (so API calls can't orphan storage files). Files go first, then the rows (cascade).
  const { data: own } = await supabase.from("projects").select("id").eq("id", id).maybeSingle();
  if (!own) return;
  const admin = adminClient();
  await purgeProjectFiles(admin, id);
  await admin.from("projects").delete().eq("id", id);
  revalidatePath("/projects");
  revalidatePath("/dashboard");
}

export async function duplicateProject(formData: FormData) {
  const id = z.string().uuid().parse(formData.get("id"));
  const { supabase, user } = await requireUser();
  const { data: src } = await supabase.from("projects").select("*").eq("id", id).single();
  if (!src) return;
  if (src.kind === "auto_clipper") return; // video-backed projects cannot be duplicated without copying files
  await supabase.from("projects").insert({
    user_id: user.id, kind: src.kind, title: `${src.title} (copy)`, settings: src.settings, status: "draft",
  });
  revalidatePath("/projects");
  revalidatePath("/dashboard");
}

const saveSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(1).max(120),
  notes: z.string().max(10000),
});

/** Autosave target for the project page. */
export async function saveProject(input: z.infer<typeof saveSchema>) {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: "Invalid input" };
  const { supabase } = await requireUser();
  const { data: current } = await supabase.from("projects").select("settings").eq("id", parsed.data.id).single();
  if (!current) return { ok: false as const, error: "Project not found" };
  const { error } = await supabase.from("projects").update({
    title: parsed.data.title,
    settings: { ...(current.settings as object), notes: parsed.data.notes },
  }).eq("id", parsed.data.id);
  if (error) return { ok: false as const, error: "Save failed" };
  revalidatePath("/projects");
  return { ok: true as const };
}

export async function updateProfile(_: { error?: string; message?: string }, form: FormData) {
  const name = z.string().trim().min(2, "Enter your name").max(80).safeParse(form.get("name"));
  if (!name.success) return { error: name.error.issues[0].message };
  const { supabase, user } = await requireUser();
  const { error } = await supabase.from("profiles").update({ full_name: name.data }).eq("id", user.id);
  if (error) return { error: "Could not update profile" };
  revalidatePath("/settings");
  revalidatePath("/dashboard");
  return { message: "Profile updated" };
}
