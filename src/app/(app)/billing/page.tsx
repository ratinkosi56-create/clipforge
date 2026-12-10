import { createClient } from "@/lib/supabase/server";
import { getViewer, timeAgo } from "@/lib/data";
import { integrationStatus } from "@/lib/env";
import { PageHeader, Stat, Empty } from "@/components/ui";

export const metadata = { title: "Billing" };

export default async function Billing() {
  const v = (await getViewer())!;
  const supabase = await createClient();
  const [tx, pay] = await Promise.all([
    supabase.from("credit_transactions").select("id, amount, reason, created_at").order("created_at", { ascending: false }).limit(20),
    supabase.from("payments").select("id, amount_cents, currency, status, description, created_at").order("created_at", { ascending: false }).limit(20),
  ]);
  const stripe = integrationStatus().find((i) => i.id === "stripe")!;

  return (
    <>
      <PageHeader title="Billing" subtitle="Your plan, credits and payment history." />
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Plan" value={<span className="capitalize">{v.tier}</span>} hint={v.periodEnd ? `Renews ${new Date(v.periodEnd).toLocaleDateString()}` : "No renewal date"} />
        <Stat label="Credits" value={v.credits} />
        <Stat label="Status" value={<span className="capitalize">{v.status}</span>} />
      </div>

      {!stripe.configured && (
        <div className="mt-6 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
          Payments are not connected yet. Upgrades and downgrades unlock once Stripe keys are added (see SETUP.md).
        </div>
      )}

      <h2 className="mb-3 mt-10 font-display text-lg font-semibold text-white">Credit activity</h2>
      {tx.data?.length ? (
        <ul className="card divide-y divide-white/[0.06]">
          {tx.data.map((t) => (
            <li key={t.id} className="flex items-center justify-between px-4 py-3 text-sm">
              <span className="text-zinc-300">{t.reason.replace(/_/g, " ")}<span className="ml-2 text-xs text-zinc-600">{timeAgo(t.created_at)}</span></span>
              <span className={t.amount > 0 ? "text-emerald-300" : "text-zinc-400"}>{t.amount > 0 ? "+" : ""}{t.amount}</span>
            </li>
          ))}
        </ul>
      ) : <Empty title="No credit activity yet" />}

      <h2 className="mb-3 mt-10 font-display text-lg font-semibold text-white">Payment history</h2>
      {pay.data?.length ? (
        <ul className="card divide-y divide-white/[0.06]">
          {pay.data.map((p) => (
            <li key={p.id} className="flex items-center justify-between px-4 py-3 text-sm">
              <span className="text-zinc-300">{p.description ?? "Payment"}<span className="ml-2 text-xs text-zinc-600">{timeAgo(p.created_at)}</span></span>
              <span className="text-zinc-300">{(p.amount_cents / 100).toFixed(2)} {p.currency.toUpperCase()} · {p.status}</span>
            </li>
          ))}
        </ul>
      ) : <Empty title="No payments" body="Payments appear here once you subscribe to a paid plan." />}
    </>
  );
}
