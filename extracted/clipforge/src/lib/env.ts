export const supabaseConfigured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
);

/** Integrations that need keys. Used to show honest status in the UI. */
export const integrations = [
  { id: "openai", label: "OpenAI", env: "OPENAI_API_KEY", usedFor: "Script writing, clip analysis, Whisper transcription, image generation" },
  { id: "elevenlabs", label: "ElevenLabs", env: "ELEVENLABS_API_KEY", usedFor: "AI voiceovers and voice library" },
  { id: "stripe", label: "Stripe", env: "STRIPE_SECRET_KEY", usedFor: "Subscriptions and payments" },
] as const;

export function integrationStatus() {
  return integrations.map((i) => ({ ...i, configured: Boolean(process.env[i.env]) }));
}
