"use client";

import { useState } from "react";

export function ContactForm() {
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    const form = e.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    try {
      const res = await fetch("/api/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      setStatus({ ok: res.ok, text: data.message ?? data.error ?? "Something went wrong." });
      if (res.ok) form.reset();
    } catch {
      setStatus({ ok: false, text: "Network error. Please try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="card space-y-4 p-6">
      <div><label className="label" htmlFor="email">Email</label><input id="email" name="email" type="email" required className="input" /></div>
      <div><label className="label" htmlFor="subject">Subject</label><input id="subject" name="subject" required minLength={3} maxLength={120} className="input" /></div>
      <div><label className="label" htmlFor="message">Message</label><textarea id="message" name="message" required minLength={10} maxLength={4000} rows={5} className="input" /></div>
      {status && <p role="status" className={`rounded-lg border px-3 py-2 text-sm ${status.ok ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-red-500/30 bg-red-500/10 text-red-300"}`}>{status.text}</p>}
      <button className="btn-primary w-full" disabled={busy}>{busy ? "Sending…" : "Send message"}</button>
    </form>
  );
}
