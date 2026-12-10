import { readFileSync } from "node:fs";
import { basename } from "node:path";
import type { Config } from "./config.ts";
import { PermanentError } from "./errors.ts";
import type { Segment, Transcript, Word } from "./types.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function send(cfg: Config, make: () => Promise<Response>, key: string | undefined = cfg.openaiKey, keyName = "OPENAI_API_KEY"): Promise<any> {
  if (!key) throw new PermanentError(`${keyName} is not configured on the worker.`);
  let last = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    let res: Response;
    try { res = await make(); }
    catch (e) { last = String(e); await sleep(1000 * 2 ** attempt); continue; }
    if (res.ok) return res.json();
    const body: any = await res.json().catch(() => ({}));
    const msg = body?.error?.message ?? `HTTP ${res.status}`;
    const code = body?.error?.code ?? body?.error?.type;
    if (res.status === 429 && code !== "insufficient_quota") {
      last = msg;
      const wait = Number(res.headers.get("retry-after")) || 2 ** attempt * 2;
      await sleep(Math.min(wait, 30) * 1000);
      continue;
    }
    if (res.status >= 500) { last = msg; await sleep(1000 * 2 ** attempt); continue; }
    // 400/401/403/insufficient_quota: retrying will not help.
    throw new PermanentError(`OpenAI error: ${msg}`);
  }
  throw new Error(`OpenAI request failed after retries: ${last}`);
}

/** Spread each segment's words evenly over the segment. Only used when the provider gives no word timestamps and the operator opted in. */
export function estimateWords(segments: Segment[]): Word[] {
  const out: Word[] = [];
  for (const s of segments) {
    const toks = s.text.split(/\s+/).filter(Boolean);
    if (!toks.length || !(s.end > s.start)) continue;
    const total = toks.reduce((n, t) => n + Math.max(2, t.length), 0);
    let at = s.start;
    for (const t of toks) { const d = ((s.end - s.start) * Math.max(2, t.length)) / total; out.push({ word: t, start: at, end: at + d }); at += d; }
  }
  return out;
}

/** Transcribe one audio file (<= 25 MB) through any OpenAI-compatible /audio/transcriptions endpoint. Needs word timestamps. */
export async function transcribeFile(cfg: Config, filePath: string): Promise<Transcript> {
  const data = await send(cfg, () => {
    const form = new FormData();
    form.append("file", new Blob([readFileSync(filePath)], { type: "audio/mpeg" }), basename(filePath));
    form.append("model", cfg.transcribeModel);
    form.append("response_format", "verbose_json");
    form.append("timestamp_granularities[]", "word");
    form.append("timestamp_granularities[]", "segment");
    return fetch(`${cfg.transcribeBase}/audio/transcriptions`, { method: "POST", headers: { Authorization: `Bearer ${cfg.transcribeKey}` }, body: form });
  }, cfg.transcribeKey, "TRANSCRIBE_API_KEY / OPENAI_API_KEY");
  let words: Word[] = (data.words ?? []).map((w: any) => ({ word: String(w.word).trim(), start: Number(w.start), end: Number(w.end) }));
  const segments: Segment[] = (data.segments ?? []).map((s: any) => ({ start: Number(s.start), end: Number(s.end), text: String(s.text).trim() }));
  if (!words.length && (data.text ?? "").trim()) {
    if (cfg.allowEstimatedWords && segments.length) words = estimateWords(segments);
    else throw new PermanentError(`Transcription model "${cfg.transcribeModel}" returned no word timestamps, which captions and exact clip cuts need. Use a model/provider that supports timestamp_granularities=word (e.g. whisper-large-v3 on Groq or a self-hosted faster-whisper server), or set TRANSCRIBE_ALLOW_ESTIMATED_WORDS=true to accept approximate caption timing.`);
  }
  return { language: data.language ?? null, duration: Number(data.duration ?? 0), text: String(data.text ?? ""), words, segments };
}

/** Chat completion constrained to a JSON schema (Structured Outputs). */
export async function chatJson<T>(cfg: Config, system: string, user: string, name: string, schema: object): Promise<T> {
  if (!cfg.analysisModel) throw new PermanentError("OPENAI_ANALYSIS_MODEL is not configured on the worker.");
  const data = await send(cfg, () =>
    fetch(`${cfg.openaiBase}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.openaiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: cfg.analysisModel,
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        response_format: { type: "json_schema", json_schema: { name, strict: true, schema } },
      }),
    }));
  const choice = data.choices?.[0];
  if (choice?.message?.refusal) throw new PermanentError(`The model declined to analyse this transcript: ${choice.message.refusal}`);
  if (choice?.finish_reason !== "stop") throw new Error(`Analysis incomplete (finish_reason=${choice?.finish_reason})`);
  try { return JSON.parse(choice.message.content) as T; }
  catch { throw new Error("Analysis returned invalid JSON"); }
}
