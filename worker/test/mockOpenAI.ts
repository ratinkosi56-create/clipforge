import http from "node:http";

/**
 * A local stand-in for the two OpenAI endpoints we call. It validates the request shape against the
 * documented API (multipart fields, json_schema strict) and returns deterministic data.
 * It cannot tell us anything about real model quality; that needs a real key.
 */
export function startMock(opts: { wordGap?: number; transcribeDelayMs?: number } = {}) {
  const gap = opts.wordGap ?? 0.45;
  const log = { transcriptions: 0, chats: 0, errors: [] as string[], failNextChat: 0, lastSystem: "", lastModel: "" };
  const srv = http.createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks);
    const send = (code: number, obj: unknown) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
    if (req.headers.authorization !== "Bearer test-key") return send(401, { error: { message: "Incorrect API key provided", type: "invalid_request_error" } });

    if (req.url === "/v1/audio/transcriptions") {
      log.transcriptions++;
      if (opts.transcribeDelayMs) await new Promise((r) => setTimeout(r, opts.transcribeDelayMs));
      const txt = body.toString("latin1");
      for (const need of ['name="model"', 'name="response_format"', "verbose_json", 'name="timestamp_granularities[]"', "word", "segment", 'name="file"']) if (!txt.includes(need)) log.errors.push(`transcription request missing ${need}`);
      const fileStart = txt.indexOf("\r\n\r\n", txt.indexOf('name="file"')) + 4;
      const seconds = Math.max(1, (body.length - fileStart) / 6000); // 48 kbps mono mp3 => 6000 bytes/s
      const words: any[] = [], segments: any[] = [];
      let t = 0.2, sentence = 0;
      while (t + 12 * gap < seconds) {
        const segStart = t; const parts: string[] = [];
        for (let i = 0; i < 12; i++) { const w = `word${sentence}x${i}`; words.push({ word: w, start: +t.toFixed(2), end: +(t + gap * 0.9).toFixed(2) }); parts.push(w); t += gap; }
        segments.push({ start: +segStart.toFixed(2), end: +(t - gap * 0.1).toFixed(2), text: ` ${parts.join(" ")}.` });
        sentence++; t += 0.3;
      }
      return send(200, { task: "transcribe", language: "english", duration: seconds, text: segments.map((s) => s.text).join(""), words, segments });
    }

    if (req.url === "/v1/chat/completions") {
      log.chats++;
      const j = JSON.parse(body.toString());
      log.lastModel = j.model; log.lastSystem = j.messages[0].content;
      if (j.response_format?.type !== "json_schema" || j.response_format.json_schema?.strict !== true) log.errors.push("chat request not strict json_schema");
      if (!/untrusted/i.test(j.messages[0].content)) log.errors.push("system prompt lacks injection guard");
      if (log.failNextChat > 0) { log.failNextChat--; return send(500, { error: { message: "server exploded" } }); }
      const lines: string[] = j.messages[1].content.split("\n");
      const idx = lines.map((l) => /^\[(\d+)\]/.exec(l)).filter(Boolean).map((m) => Number(m![1]));
      const min = Number(/Target (\d+)-/.exec(j.messages[0].content)![1]);
      // Candidates every ~min seconds (5.4s segments), plus deliberately bad ones to exercise validation.
      const per = Math.ceil(min / 5.7) + 1;
      const clips: any[] = [];
      for (let s = idx[0]; s + per <= idx[idx.length - 1]; s += per + 2) clips.push({ start_segment: s, end_segment: s + per, title: `Moment starting at segment ${s}`, score: 90 - clips.length * 5, category: "story", reason: "mock" });
      clips.push({ start_segment: 9999, end_segment: 10001, title: "out of range", score: 100, category: "hook", reason: "bad" });
      clips.push({ start_segment: idx[0] + 3, end_segment: idx[0] + 2, title: "reversed", score: 99, category: "hook", reason: "bad" });
      return send(200, { choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ clips }) } }] });
    }
    send(404, { error: { message: "not found" } });
  }).listen(0);
  return { url: `http://127.0.0.1:${(srv.address() as any).port}/v1`, log, close: () => srv.close() };
}
