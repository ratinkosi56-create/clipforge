import "server-only";
import { adminClient } from "@/lib/supabase/admin";

/** Delete every storage file that belongs to a project (source, thumbnails, clips, exports). Returns how many were removed. */
export async function purgeProjectFiles(admin: ReturnType<typeof adminClient>, projectId: string): Promise<number> {
  const [vids, clips] = await Promise.all([
    admin.from("uploaded_videos").select("storage_path, thumbnail_path").eq("project_id", projectId),
    admin.from("generated_clips").select("id, storage_path").eq("project_id", projectId),
  ]);
  const ids = (clips.data ?? []).map((c) => c.id);
  const exps = ids.length ? await admin.from("exports").select("storage_path").in("clip_id", ids) : { data: [] as { storage_path: string | null }[] };
  const paths = [
    ...(vids.data ?? []).flatMap((v) => [v.storage_path, v.thumbnail_path]),
    ...(clips.data ?? []).map((c) => c.storage_path),
    ...(exps.data ?? []).map((e) => e.storage_path),
  ].filter((p): p is string => !!p);
  for (let i = 0; i < paths.length; i += 100) await admin.storage.from("videos").remove(paths.slice(i, i + 100));
  return paths.length;
}

