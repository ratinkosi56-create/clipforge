import { AuthForm, AuthShell } from "@/components/AuthForm";
import { resetPassword } from "@/app/auth/actions";

export const metadata = { title: "Choose a new password" };

export default function ResetPage() {
  return (
    <AuthShell title="Choose a new password" subtitle="Pick something you haven't used before.">
      <AuthForm
        action={resetPassword}
        submitLabel="Update password"
        fields={[
          { name: "password", label: "New password", type: "password", autoComplete: "new-password" },
          { name: "confirm", label: "Confirm password", type: "password", autoComplete: "new-password" },
        ]}
      />
    </AuthShell>
  );
}
