import Link from "next/link";
import { AuthForm, AuthShell } from "@/components/AuthForm";
import { forgotPassword } from "@/app/auth/actions";

export const metadata = { title: "Reset password" };

export default function ForgotPage() {
  return (
    <AuthShell title="Reset your password" subtitle="We'll email you a link to choose a new one.">
      <AuthForm
        action={forgotPassword}
        submitLabel="Send reset link"
        fields={[{ name: "email", label: "Email", type: "email", autoComplete: "email" }]}
        footer={<Link href="/login" className="text-forge-400 hover:underline">Back to log in</Link>}
      />
    </AuthShell>
  );
}
