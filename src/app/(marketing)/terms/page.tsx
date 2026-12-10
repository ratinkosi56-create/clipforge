import { LegalPage } from "@/components/LegalPage";

export const metadata = { title: "Terms of Service" };

export default function Terms() {
  return (
    <LegalPage title="Terms of Service" sections={[
      ["Using ClipForge", "You may use ClipForge to create video content from material you own or have permission to use. You are responsible for the content you upload or import."],
      ["Accounts", "Keep your credentials secure. You are responsible for activity under your account."],
      ["Acceptable use", "Do not upload unlawful content, infringe others' rights, impersonate people without their consent, or attempt to bypass third-party platform restrictions."],
      ["Credits and billing", "Paid plans renew until cancelled. Credits are consumed by AI features and may be non-refundable once used."],
      ["Your content", "You retain rights to your content. You grant ClipForge the limited license needed to process and store it to provide the service."],
      ["Liability", "The service is provided as is to the extent permitted by law."],
    ]} />
  );
}
