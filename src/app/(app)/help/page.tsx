import { ContactForm } from "@/components/ContactForm";
import { FaqList } from "@/components/FaqList";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Help & Support" };

export default function Help() {
  return (
    <>
      <PageHeader title="Help & Support" subtitle="Find answers or message the team." />
      <div className="grid gap-8 lg:grid-cols-2">
        <FaqList />
        <ContactForm />
      </div>
    </>
  );
}
