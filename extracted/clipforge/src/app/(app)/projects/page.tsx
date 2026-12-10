import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { timeAgo } from "@/lib/data";
import { deleteProject, duplicateProject } from "@/app/actions/projects";
import { PageHeader, StatusBadge, KindChip, Empty } from "@/components/ui";

export const metadata = { title: "My Projects" };

const tabs = [
  { id: "all", label: "All" },
  { id: "recent", label: "Recently edited" },
  { id: "completed", label: "Completed" },
  { id: "processing", label: "Processing" },
  { id: "failed", label: "Failed" },
  { id: "draft", label: "Drafts" },
];

export default async function Projects(props: { searchParams: Promise<{ tab?: string; q?: string }> }) {
  const searchParams = await props.searchParams;
  const tab = tabs.some((t) => t.id === searchParams.tab) ? searchParams.tab! : "all";
  const q = (searchParams.q ?? "").trim().slice(0, 80).replace(/[%,()]/g, "");
  const supabase = await createClient();

  let query = supabase.from("projects").select("id, title, kind, status, updated_at").order("updated_at", { ascending: false });
  if (["completed", "processing", "failed", "draft"].includes(tab)) query = query.eq("status", tab);
  if (tab === "recent") query = query.gte("updated_at", new Date(Date.now() - 7 * 864e5).toISOString());
  if (q) query = query.ilike("title", `%${q}%`);
  const { data: projects } = await query.limit(100);

  return (
    <>
      <PageHeader title="My Projects" subtitle="Everything you've created, saved automatically."
        action={<Link href="/create" className="btn-primary">New project</Link>} />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {tabs.map((t) => (
            <Link key={t.id} href={`/projects?tab=${t.id}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
              className={`rounded-full px-3 py-1.5 text-sm transition ${tab === t.id ? "bg-forge-500 text-white" : "bg-white/5 text-zinc-400 hover:text-white"}`}>{t.label}</Link>
          ))}
        </div>
        <form className="w-full sm:w-64">
          <input type="hidden" name="tab" value={tab} />
          <input name="q" defaultValue={q} placeholder="Search projects…" className="input" aria-label="Search projects" />
        </form>
      </div>

      {projects?.length ? (
        <ul className="card divide-y divide-white/[0.06]">
          {projects.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <Link href={`/projects/${p.id}`} className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-white hover:text-forge-400">{p.title}</p>
                <div className="mt-0.5 flex items-center gap-2"><KindChip kind={p.kind} /><span className="text-xs text-zinc-600">· {timeAgo(p.updated_at)}</span></div>
              </Link>
              <StatusBadge status={p.status} />
              <div className="flex gap-1.5">
                {p.kind !== "auto_clipper" && <form action={duplicateProject}><input type="hidden" name="id" value={p.id} /><button className="btn-ghost !px-3 !py-1.5 text-xs">Duplicate</button></form>}
                <form action={deleteProject}><input type="hidden" name="id" value={p.id} /><button className="btn-ghost !px-3 !py-1.5 text-xs text-red-300 hover:!bg-red-500/10">Delete</button></form>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title={q ? "No projects match your search" : "Nothing here yet"} body="Projects you create will appear in this list."
          action={<Link href="/create" className="btn-primary">Create a project</Link>} />
      )}
    </>
  );
}
