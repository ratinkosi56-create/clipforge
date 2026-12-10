import Link from "next/link";
import { getViewer } from "@/lib/data";
import { SettingsForm } from "@/components/SettingsForm";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Settings" };

export default async function Settings() {
  const v = (await getViewer())!;
  return (
    <>
      <PageHeader title="Settings" subtitle="Manage your profile and account." />
      <SettingsForm name={v.name} email={v.user.email ?? ""} />
      <div className="card mt-6 max-w-xl p-6">
        <h2 className="font-medium text-white">Password</h2>
        <p className="mt-1 text-sm text-zinc-400">Change it with an emailed reset link.</p>
        <Link href="/forgot-password" className="btn-ghost mt-4">Reset password</Link>
      </div>
    </>
  );
}
