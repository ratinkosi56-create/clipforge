import Link from "next/link";
import { AuthForm, AuthShell } from "@/components/AuthForm";
import { signUp } from "@/app/auth/actions";

export const metadata = { title: "Sign up" };

export default function SignupPage() {
  return (
    <AuthShell title="Start creating" subtitle="Free plan includes 30 AI credits. No card needed.">
      <AuthForm
        action={signUp}
        google
        submitLabel="Create account"
        fields={[
          { name: "name", label: "Full name", autoComplete: "name", placeholder: "Alex Rivera" },
          { name: "email", label: "Email", type: "email", autoComplete: "email", placeholder: "you@example.com" },
          { name: "password", label: "Password", type: "password", autoComplete: "new-password", placeholder: "At least 8 characters" },
        ]}
        footer={<>Already have an account? <Link href="/login" className="text-forge-400 hover:underline">Log in</Link></>}
      />
      <p className="mt-5 text-center text-xs text-zinc-500">
        By signing up you agree to our <Link href="/terms" className="underline">Terms</Link> and <Link href="/privacy" className="underline">Privacy Policy</Link>.
      </p>
    </AuthShell>
  );
}
