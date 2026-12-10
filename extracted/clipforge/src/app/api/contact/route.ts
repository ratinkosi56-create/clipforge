import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { supabaseConfigured } from "@/lib/env";

const schema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  subject: z.string().trim().min(3, "Subject is too short").max(120),
  message: z.string().trim().min(10, "Message is too short").max(4000),
});

export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  if (!supabaseConfigured) {
    return NextResponse.json({ error: "Support inbox isn't connected yet (Supabase not configured)." }, { status: 503 });
  }
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { error } = await supabase.from("support_requests").insert({ ...parsed.data, user_id: user?.id ?? null });
  if (error) return NextResponse.json({ error: "Could not send your message. Please try again." }, { status: 500 });
  return NextResponse.json({ message: "Thanks! We'll get back to you by email." });
}
