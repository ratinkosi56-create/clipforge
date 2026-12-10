/** Only same-site relative paths; blocks //evil.com, /\\evil.com and absolute URLs. */
export function safeRedirect(v: unknown, fallback: string): string {
  const s = typeof v === "string" ? v : "";
  return /^\/(?![/\\])[\w\-./?=&%]*$/.test(s) ? s : fallback;
}
