import * as tus from "tus-js-client";

export type UploadTarget = { objectPath: string; contentType: string };
export type StartOpts = {
  endpoint: string;
  anonKey: string;
  /** Called before EVERY request, so long uploads and resumes always carry a fresh, unexpired access token. */
  getToken: () => Promise<string | null>;
  file: Blob | Buffer;
  target: UploadTarget;
  bucket?: string;
  onProgress?: (sent: number, total: number) => void;
  onError: (e: Error, info: { retriesExhausted: boolean }) => void;
  onSuccess: () => void;
  retryDelays?: number[];
  /** Test/Node hooks; browsers use localStorage defaults. */
  urlStorage?: tus.UrlStorage;
  fingerprint?: (file: any, options: tus.UploadOptions) => Promise<string>;
};

/**
 * Resumable upload to Supabase Storage (TUS). Survives: network drops (automatic retries), expired tokens
 * (401 -> fresh token -> retry), a closed tab / reload (the stored upload URL lets the next start continue from
 * the server's offset). Starting again with the same file never re-sends bytes the server already has.
 */
export async function startResumableUpload(o: StartOpts): Promise<{ abort: () => Promise<void> }> {
  const up = new tus.Upload(o.file as Blob, {
    endpoint: o.endpoint,
    retryDelays: o.retryDelays ?? [0, 3000, 5000, 10000, 20000, 30000],
    headers: { apikey: o.anonKey, "x-upsert": "false" },
    uploadDataDuringCreation: true,
    removeFingerprintOnSuccess: true,
    metadata: { bucketName: o.bucket ?? "videos", objectName: o.target.objectPath, contentType: o.target.contentType, cacheControl: "3600" },
    chunkSize: 6 * 1024 * 1024, // Supabase requires exactly 6 MB chunks
    // only override tus-js-client's defaults (localStorage / browser fingerprint) when explicitly provided
    ...(o.urlStorage ? { urlStorage: o.urlStorage } : {}),
    ...(o.fingerprint ? { fingerprint: o.fingerprint } : {}),
    onBeforeRequest: async (req) => {
      const t = await o.getToken();
      if (t) req.setHeader("Authorization", `Bearer ${t}`);
    },
    onShouldRetry: (err, attempt, options) => {
      const status = (err as tus.DetailedError).originalResponse?.getStatus();
      if (status === 401 && attempt < 3) return true; // token was stale; the next request gets a fresh one
      if (status === 403 || status === 413 || status === 415) return false;
      // tus-js-client's own rule: retry network errors, 5xx, 409, 423
      return defaultShouldRetry(err);
    },
    onProgress: o.onProgress,
    onError: (e) => o.onError(e, { retriesExhausted: true }),
    onSuccess: () => o.onSuccess(),
  });
  const prev = await up.findPreviousUploads().catch(() => []);
  if (prev.length) up.resumeFromPreviousUpload(prev[prev.length - 1]);
  up.start();
  return { abort: () => up.abort(false) }; // keep server state + stored URL so it can be resumed
}

function defaultShouldRetry(err: Error): boolean {
  const e = err as tus.DetailedError;
  const status = e.originalResponse ? e.originalResponse.getStatus() : 0;
  return !(status >= 400 && status < 500 && status !== 409 && status !== 423);
}
