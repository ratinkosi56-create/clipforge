import { createClient } from "@/lib/supabase/server";

export async function getViewer() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const [profile, sub, credits, admin] = await Promise.all([
    supabase.from("profiles").select("full_name, avatar_url").eq("id", user.id).single(),
    supabase.from("subscriptions").select("tier, billing_interval, status, current_period_end").eq("user_id", user.id).single(),
    supabase.from("credit_balances").select("balance").eq("user_id", user.id).single(),
    supabase.from("admin_roles").select("role").eq("user_id", user.id).maybeSingle(),
  ]);
  return {
    user,
    name: profile.data?.full_name ?? user.email?.split("@")[0] ?? "there",
    tier: (sub.data?.tier ?? "free") as string,
    interval: sub.data?.billing_interval ?? "monthly",
    status: sub.data?.status ?? "active",
    periodEnd: sub.data?.current_period_end ?? null,
    credits: credits.data?.balance ?? 0,
    isAdmin: Boolean(admin.data),
  };
}

export type Viewer = NonNullable<Awaited<ReturnType<typeof getViewer>>>;

export function timeAgo(iso: string) {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  const m = Math.floor(s / 60); if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60); if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24); return `${d}d ago`;
}
