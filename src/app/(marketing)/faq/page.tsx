import { FaqList } from "@/components/FaqList";

export const metadata = { title: "FAQ" };

export default function FaqPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-20">
      <h1 className="mb-8 text-center font-display text-4xl font-semibold text-white">Frequently asked questions</h1>
      <FaqList />
    </main>
  );
}
