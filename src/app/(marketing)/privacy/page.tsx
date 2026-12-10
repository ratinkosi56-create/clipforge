import { LegalPage } from "@/components/LegalPage";

export const metadata = { title: "Privacy Policy" };

export default function Privacy() {
  return (
    <LegalPage title="Privacy Policy" sections={[
      ["What we collect", "Account details (name, email), the videos and text you upload, project settings, and usage data such as credit consumption."],
      ["How we use it", "To run the service: processing video, generating captions and voiceovers, billing and support."],
      ["Third-party processors", "Depending on features you use, content may be sent to providers such as OpenAI (transcription, text, images), ElevenLabs (voice) and Stripe (payments). Only configured providers receive data."],
      ["Storage and security", "Files and records are stored in your Supabase project with row-level security so users can only access their own data."],
      ["Your choices", "You can delete projects at any time and contact us to delete your account."],
    ]} />
  );
}
