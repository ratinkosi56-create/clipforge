import { createClient } from "@/lib/supabase/server";
import { kindLabel } from "@/lib/tools";
import { PageHeader, Empty } from "@/components/ui";

export const metadata = { title: "Templates" };

export default async function Templates() {
  const { data } = await (await createClient()).from("templates").select("id, name, kind, min_tier").eq("is_published", true).order("created_at", { ascending: false });
  return (
    <>
      <PageHeader title="Templates" subtitle="Starting points for your videos." />
      {data?.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.map((t) => (
            <div key={t.id} className="card p-5"><p className="font-medium text-white">{t.name}</p><p className="mt-1 text-xs text-zinc-500">{kindLabel[t.kind as keyof typeof kindLabel]} · <span className="capitalize">{t.min_tier}</span>+</p></div>
          ))}
        </div>
      ) : <Empty title="No templates published" body="Templates are managed by admins and will appear here." />}
    </>
  );
}
