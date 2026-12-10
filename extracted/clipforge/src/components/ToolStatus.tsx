import Link from "next/link";
import { createProject } from "@/app/actions/projects";
import { integrationStatus } from "@/lib/env";
import { tools } from "@/lib/tools";
import { PageHeader } from "./ui";

export function ToolStatus({ toolId }: { toolId: string }) {
  const tool = tools.find((t) => t.id === toolId)!;
  const status = integrationStatus();
  return (
    <>
      <PageHeader title={tool.label} subtitle={tool.summary} />
      <div className="card max-w-2xl space-y-5 p-6">
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-300">
          Not operational yet. This tool is built in phase {tool.phase} of the roadmap. Nothing here is simulated.
        </div>
        <div>
          <h2 className="text-sm font-medium text-white">What it will need</h2>
          <ul className="mt-2 space-y-1.5 text-sm text-zinc-400">
            {tool.needs.map((n) => {
              const s = status.find((x) => x.id === n)!;
              return (
                <li key={n} className="flex items-center justify-between gap-3">
                  <span>{s.label}: {s.usedFor}</span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${s.configured ? "bg-emerald-500/15 text-emerald-300" : "bg-zinc-500/15 text-zinc-300"}`}>
                    {s.configured ? "Key set" : `Needs ${s.env}`}
                  </span>
                </li>
              );
            })}
            {tool.infra.map((i) => <li key={i}>• {i}</li>)}
            {!tool.needs.length && !tool.infra.length && <li>No external services.</li>}
          </ul>
        </div>
        {tool.kind && (
          <form action={createProject} className="flex flex-wrap gap-3">
            <input type="hidden" name="kind" value={tool.kind} />
            <button className="btn-primary">Start a draft project</button>
            <Link href="/projects" className="btn-ghost">My Projects</Link>
          </form>
        )}
      </div>
    </>
  );
}
