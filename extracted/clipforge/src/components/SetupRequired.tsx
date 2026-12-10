import { Logo } from "./Logo";

export function SetupRequired() {
  return (
    <main className="grid min-h-screen place-items-center px-4">
      <div className="card max-w-lg p-8">
        <Logo />
        <h1 className="mt-6 font-display text-2xl font-semibold text-white">Connect Supabase to continue</h1>
        <p className="mt-3 text-sm leading-relaxed text-zinc-400">
          The dashboard needs a database and authentication. Create a free Supabase project, run the migration in
          <code className="mx-1 rounded bg-white/10 px-1.5 py-0.5 text-xs">supabase/migrations/0001_init.sql</code>
          and copy your keys into <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">.env.local</code>. Full steps are in SETUP.md.
        </p>
      </div>
    </main>
  );
}
