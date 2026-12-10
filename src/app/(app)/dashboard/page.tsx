import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getViewer, timeAgo } from "@/lib/data";
import { createOptions } from "@/lib/tools";
import { createProject } from "@/app/actions/projects";
import { PageHeader, Stat, StatusBadge, KindChip, Empty } from "@/components/ui";
import { plans } from "@/lib/content";
import { formatBytes } from "@/lib/clipper";

export const metadata = { title: "Dashboard" };

export default async function Dashboard() {
  const viewer = (await getViewer())!;
  const supabase = await createClient();
  const monthStart = new Date(); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);

  const [recent, completed, jobs, spent, vids, clipCount, activity] = await Promise.all([
    supabase.from("projects").select("id, title, kind, status, updated_at").order("updated_at", { ascending: false }).limit(5),
    supabase.from("projects").select("id", { count: "exact", head: true }).eq("status", "completed"),
    supabase.from("processing_jobs").select("id, type, status, progress, created_at").in("status", ["queued", "running"]).order("created_at", { ascending: false }).limit(5),
    supabase.from("credit_transactions").select("amount").lt("amount", 0).gte("created_at", monthStart.toISOString()),
    supabase.from("uploaded_videos").select("status, size_bytes"),
    supabase.from("generated_clips").select("id", { count: "exact", head: true }),
    supabase.from("processing_jobs").select("id, type, status, error, created_at, finished_at").order("created_at", { ascending: false }).limit(6),
  ]);
  const videoRows = vids.data ?? [];
  const storageBytes = videoRows.reduce((n, v) => n + Number(v.size_bytes ?? 0), 0);
  const processingVideos = videoRows.filter((v) => v.status === "processing").length;
  const jobLabel: Record<string, string> = { analyze_video: "Video analysis", render_clip: "Clip render", export_clip: "Export" };

  const used = (spent.data ?? []).reduce((n, r) => n + Math.abs(r.amount), 0);
  const plan = plans.find((p) => p.tier === viewer.tier);
  const allowance = parseInt(plan?.features[0] ?? "0", 10) || 0;

  return (
    <>
      <PageHeader title={`Welcome back, ${viewer.name.split(" ")[0]}`} subtitle="Here's what's happening in your workspace." />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="AI credits" value={viewer.credits} hint="Available now" />
        <Stat label="Plan" value={<span className="capitalize">{viewer.tier}</span>} hint={viewer.interval === "annual" ? "Billed annually" : "Billed monthly"} />
        <Stat label="Videos generated" value={completed.count ?? 0} hint="Completed projects" />
        <Stat label="Credits used this month" value={used} hint={allowance ? `of ${allowance} monthly allowance` : undefined} />
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Uploaded videos" value={videoRows.length} />
        <Stat label="Generated clips" value={clipCount.count ?? 0} />
        <Stat label="Processing" value={processingVideos} hint="Videos being analysed" />
        <Stat label="Storage used" value={formatBytes(storageBytes)} hint="Source uploads" />
      </div>

      <h2 className="mb-3 mt-10 font-display text-lg font-semibold text-white">Quick create</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {createOptions.map((o) => (
          <form key={o.kind} action={createProject}>
            <input type="hidden" name="kind" value={o.kind} />
            <button className="card w-full p-4 text-left transition hover:border-forge-500/40 hover:bg-ink-700/70">
              <p className="font-medium text-white">{o.label}</p>
              <p className="mt-1 text-xs text-zinc-500">{o.summary}</p>
            </button>
          </form>
        ))}
      </div>

      <div className="mt-10 grid gap-6 lg:grid-cols-[2fr_1fr]">
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-white">Recent projects</h2>
            <Link href="/projects" className="text-sm text-forge-400 hover:underline">View all</Link>
          </div>
          {recent.data?.length ? (
            <ul className="card divide-y divide-white/[0.06]">
              {recent.data.map((p) => (
                <li key={p.id}>
                  <Link href={`/projects/${p.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-white/[0.03]">
                    <div className="min-w-0"><p className="truncate text-sm font-medium text-white">{p.title}</p><KindChip kind={p.kind} /></div>
                    <div className="flex shrink-0 items-center gap-3"><span className="hidden text-xs text-zinc-500 sm:block">{timeAgo(p.updated_at)}</span><StatusBadge status={p.status} /></div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <Empty title="No projects yet" body="Pick a quick-create option above to start your first project." />}
        </section>

        <section>
          <h2 className="mb-3 font-display text-lg font-semibold text-white">Recent activity</h2>
          {activity.data?.length ? (
            <ul className="card mb-6 divide-y divide-white/[0.06]">
              {activity.data.map((j) => (
                <li key={j.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm">
                  <span className="min-w-0 truncate text-zinc-300">{jobLabel[j.type] ?? j.type}<span className="ml-2 text-xs text-zinc-600">{timeAgo(j.created_at)}</span></span>
                  <StatusBadge status={j.status} />
                </li>
              ))}
            </ul>
          ) : <div className="mb-6"><Empty title="No activity yet" body="Uploads, renders and exports appear here." /></div>}
          <h2 className="mb-3 font-display text-lg font-semibold text-white">Processing jobs</h2>
          {jobs.data?.length ? (
            <ul className="card divide-y divide-white/[0.06]">
              {jobs.data.map((j) => (
                <li key={j.id} className="px-4 py-3">
                  <div className="flex items-center justify-between"><span className="text-sm text-white">{j.type}</span><StatusBadge status={j.status} /></div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-forge-500" style={{ width: `${j.progress}%` }} /></div>
                </li>
              ))}
            </ul>
          ) : <Empty title="Nothing processing" body="Running and queued jobs show up here." />}
        </section>
      </div>
    </>
  );
}
