import { createOptions } from "@/lib/tools";
import { createProject } from "@/app/actions/projects";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Create Video" };

export default function Create() {
  return (
    <>
      <PageHeader title="Create a video" subtitle="Choose a format. Your project is created and saved right away." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {createOptions.map((o) => (
          <form key={o.kind} action={createProject}>
            <input type="hidden" name="kind" value={o.kind} />
            <button className="card w-full p-6 text-left transition hover:border-forge-500/40 hover:bg-ink-700/70">
              <p className="font-display text-lg font-semibold text-white">{o.label}</p>
              <p className="mt-1.5 text-sm text-zinc-400">{o.summary}</p>
            </button>
          </form>
        ))}
      </div>
    </>
  );
}
