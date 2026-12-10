import { createClient } from "@/lib/supabase/server";
import { integrationStatus } from "@/lib/env";
import { PageHeader, Empty } from "@/components/ui";

export const metadata = { title: "My Voices" };

export default async function Voices() {
  const { data } = await (await createClient()).from("voice_profiles").select("id, name, provider, is_favorite").order("created_at", { ascending: false });
  const el = integrationStatus().find((i) => i.id === "elevenlabs")!;
  return (
    <>
      <PageHeader title="My Voices" subtitle="Voices you've saved. Custom voices need the owner's consent." />
      {!el.configured && (
        <div className="mb-6 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
          Adding voices needs {el.env}. Not configured yet (see SETUP.md).
        </div>
      )}
      {data?.length ? (
        <ul className="card divide-y divide-white/[0.06]">
          {data.map((v) => <li key={v.id} className="flex justify-between px-4 py-3 text-sm"><span className="text-white">{v.name}{v.is_favorite && " ★"}</span><span className="text-zinc-500">{v.provider}</span></li>)}
        </ul>
      ) : <Empty title="No saved voices" body="Voices you save from the AI Voiceover studio will show up here." />}
    </>
  );
}
