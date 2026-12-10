"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { safeRedirect } from "@/lib/redirect";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { supabaseConfigured } from "@/lib/env";

export type FormState = { error?: string; message?: string };

const email = z.string().trim().email("Enter a valid email address");
const password = z.string().min(8, "Password must be at least 8 characters").max(72);

async function origin() {
  return process.env.NEXT_PUBLIC_SITE_URL || (await headers()).get("origin") || "http://localhost:3000";
}
const notConfigured: FormState = {
  error: "Supabase isn't configured yet. Add your keys to .env.local (see SETUP.md).",
};

export async function signIn(_: FormState, form: FormData): Promise<FormState> {
  if (!supabaseConfigured) return notConfigured;
  const parsed = z.object({ email, password: z.string().min(1, "Enter your password") })
    .safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { error } = await (await createClient()).auth.signInWithPassword(parsed.data);
  if (error) return { error: error.message };
  const next = String(form.get("next") || "/dashboard");
  redirect(safeRedirect(next, "/dashboard"));
}

export async function signUp(_: FormState, form: FormData): Promise<FormState> {
  if (!supabaseConfigured) return notConfigured;
  const parsed = z.object({ name: z.string().trim().min(2, "Enter your name").max(80), email, password })
    .safeParse({ name: form.get("name"), email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { data, error } = await (await createClient()).auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.name },
      emailRedirectTo: `${await origin()}/auth/callback?next=/dashboard`,
    },
  });
  if (error) return { error: error.message };
  // Email confirmation disabled in Supabase: signUp already returned a session, so go straight in.
  if (data.session) redirect("/dashboard");
  return { message: "Check your inbox to verify your email, then log in." };
}

export async function forgotPassword(_: FormState, form: FormData): Promise<FormState> {
  if (!supabaseConfigured) return notConfigured;
  const parsed = email.safeParse(form.get("email"));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { error } = await (await createClient()).auth.resetPasswordForEmail(parsed.data, {
    redirectTo: `${await origin()}/auth/callback?next=/reset-password`,
  });
  if (error) return { error: error.message };
  return { message: "If that email has an account, a reset link is on its way." };
}

export async function resetPassword(_: FormState, form: FormData): Promise<FormState> {
  if (!supabaseConfigured) return notConfigured;
  const parsed = z.object({ password, confirm: z.string() })
    .refine((d) => d.password === d.confirm, { message: "Passwords don't match" })
    .safeParse({ password: form.get("password"), confirm: form.get("confirm") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { error } = await (await createClient()).auth.updateUser({ password: parsed.data.password });
  if (error) return { error: error.message };
  redirect("/dashboard");
}

export async function signOut() {
  if (supabaseConfigured) await (await createClient()).auth.signOut();
  redirect("/");
}

export async function signInWithGoogle() {
  if (!supabaseConfigured) redirect("/login?error=not_configured");
  const { data, error } = await (await createClient()).auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${await origin()}/auth/callback?next=/dashboard` },
  });
  if (error || !data.url) redirect("/login?error=oauth");
  redirect(data.url);
}
