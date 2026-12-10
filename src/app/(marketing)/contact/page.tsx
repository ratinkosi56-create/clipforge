import { ContactForm } from "@/components/ContactForm";

export const metadata = { title: "Contact" };

export default function ContactPage() {
  return (
    <main className="mx-auto max-w-xl px-4 py-20">
      <h1 className="font-display text-4xl font-semibold text-white">Contact us</h1>
      <p className="mb-8 mt-3 text-zinc-400">Questions, feedback or support: send us a message.</p>
      <ContactForm />
    </main>
  );
}
