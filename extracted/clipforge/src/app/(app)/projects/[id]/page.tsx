import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { tools, kindLabel } from "@/lib/tools";
import { ProjectEditor } from "@/components/ProjectEditor";
import { StatusBadge } from "@/components/ui";
import { ClipperProject } from "@/components/ClipperProject";

export const metadata = { title: "Project" };

export default async function ProjectPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) notFound();
  const supabase = await createClient();
  const { data: p } = await supabase.from("projects").select("*").eq("id", params.id).single();
  if (!p) notFound();
  const tool = tools.find((t) => t.kind === p.kind);
  const notes = ((p.settings as { notes?: string })?.notes) ?? "";

  if (p.kind === "auto_clipper") {
    return (
      <>
        <Link href="/projects" className="text-sm text-zinc-500 hover:text-white">← My Projects</Link>
        <div className="mb-6 mt-3 flex items-center gap-3">
          <h1 className="font-display text-2xl font-semibold text-white">{p.title}</h1>
        </div>
        <ClipperProject projectId={p.id} title={p.title} projectStatus={p.status} />
      </>
    );
  }

  return (
    <>
      <Link href="/projects" className="text-sm text-zinc-500 hover:text-white">← My Projects</Link>
      <div className="mb-6 mt-3 flex items-center gap-3">
        <h1 className="font-display text-2xl font-semibold text-white">{kindLabel[p.kind as keyof typeof kindLabel]}</h1>
        <StatusBadge status={p.status} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <ProjectEditor id={p.id} initialTitle={p.title} initialNotes={notes} />
        <aside className="card h-fit space-y-3 p-5">
          <h2 className="font-medium text-white">Rendering</h2>
          <p className="text-sm leading-relaxed text-zinc-400">
            Video generation for this project type isn&apos;t available yet. It arrives with the processing engine
            {tool ? ` (phase ${tool.phase}).` : "."} Your settings and script are saved so nothing is lost.
          </p>
          {tool && <Link href={tool.href} className="btn-ghost w-full">See what&apos;s needed</Link>}
        </aside>
      </div>
    </>
  );
}
