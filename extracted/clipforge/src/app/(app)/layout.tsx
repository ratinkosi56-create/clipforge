import { redirect } from "next/navigation";
import { Sidebar } from "@/components/Sidebar";
import { SetupRequired } from "@/components/SetupRequired";
import { supabaseConfigured } from "@/lib/env";
import { getViewer } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  if (!supabaseConfigured) return <SetupRequired />;
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  return (
    <div className="min-h-screen">
      <Sidebar name={viewer.name} tier={viewer.tier} credits={viewer.credits} />
      <div className="lg:pl-64">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8">{children}</div>
      </div>
    </div>
  );
}
