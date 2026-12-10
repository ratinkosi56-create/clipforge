"use client";

import { useFormState, useFormStatus } from "react-dom";
import { updateProfile } from "@/app/actions/projects";

function Save() {
  const { pending } = useFormStatus();
  return <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Save changes"}</button>;
}

export function SettingsForm({ name, email }: { name: string; email: string }) {
  const [state, action] = useFormState(updateProfile, {} as { error?: string; message?: string });
  return (
    <form action={action} className="card max-w-xl space-y-4 p-6">
      <div><label className="label" htmlFor="name">Full name</label><input id="name" name="name" defaultValue={name} required className="input" /></div>
      <div><label className="label" htmlFor="email">Email</label><input id="email" value={email} disabled className="input opacity-60" /></div>
      {state.error && <p role="alert" className="text-sm text-red-300">{state.error}</p>}
      {state.message && <p role="status" className="text-sm text-emerald-300">{state.message}</p>}
      <Save />
    </form>
  );
}
