import { PricingTable } from "@/components/PricingTable";

export const metadata = { title: "Pricing" };

export default function PricingPage() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-20">
      <h1 className="text-center font-display text-4xl font-semibold text-white">Pricing</h1>
      <p className="mx-auto mb-10 mt-3 max-w-xl text-center text-zinc-400">Start free. Upgrade when you need more credits and exports.</p>
      <PricingTable />
    </main>
  );
}
