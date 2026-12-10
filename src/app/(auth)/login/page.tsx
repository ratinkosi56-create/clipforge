import Link from "next/link";
import { AuthForm, AuthShell } from "@/components/AuthForm";
import { signIn } from "@/app/auth/actions";

export const metadata = { title: "Log in" };

export default async function LoginPage(props: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const searchParams = await props.searchParams;
  return (
    <AuthShell title="Welcome back" subtitle="Log in to your ClipForge workspace.">
      {searchParams.error && (
        <p className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {searchParams.error === "not_configured" ? "Supabase isn't configured yet. See SETUP.md." : "Sign-in failed. Please try again."}
        </p>
      )}
      <AuthForm
        action={signIn}
        google
        hidden={{ next: searchParams.next ?? "/dashboard" }}
        submitLabel="Log in"
        fields={[
          { name: "email", label: "Email", type: "email", autoComplete: "email", placeholder: "you@example.com" },
          { name: "password", label: "Password", type: "password", autoComplete: "current-password" },
        ]}
        footer={<><Link href="/forgot-password" className="text-forge-400 hover:underline">Forgot password?</Link><span className="mx-2">·</span><Link href="/signup" className="text-forge-400 hover:underline">Create account</Link></>}
      />
    </AuthShell>
  );
}
