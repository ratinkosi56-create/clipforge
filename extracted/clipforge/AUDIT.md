# ClipForge technical audit (2026-12-09)

Scope: Phases 1-3 as built. Nothing was rebuilt; defects found were fixed in place.
**Evidence levels used below**
- **TESTED** = executed in this audit and passed (command given).
- **STAND-IN** = executed against a local stand-in (real Postgres + real migrations/RLS + real ffmpeg, but a fake Supabase HTTP layer and a mock OpenAI). Proves our logic, not the vendor's service.
- **NOT VERIFIED** = needs your real accounts/keys; no claim is made.

## What could not be verified here (and why)
| Item | Reason | How you verify |
|---|---|---|
| Real Supabase Auth (email confirmation, OAuth, password reset mails), real Storage limits/policies, real TUS server | no account/keys, no network to supabase.com | `node --env-file=.env.local scripts/doctor.mjs` then sign up and upload a file |
| Real OpenAI transcription accuracy and word-timing quality | no key | `node --env-file=worker/.env scripts/doctor.mjs --worker --audio sample.mp3`, then one real video |
| Quality of AI clip selection ("is it a good moment?") | needs a real model and real content | judge real results; prompts are grounded in transcript segments and validated, but taste is untested |
| Docker image build of the worker | no Docker daemon here | `docker build worker` |
| Real speech in captions | test audio is synthetic tone / mock transcripts | one real video |
| Files near 2 GB, many concurrent users, long-running memory behaviour | not load-tested | stage with a real large file |

## Fully working (TESTED unless marked)
- **Database & RLS** (real Postgres 16, migrations 0001-0003): users see only their own rows; cannot edit credits, clips' paths/trim, jobs, payments; cannot call queue/credit functions; cannot delete projects via API. `npm run test:sql`.
- **Cross-user isolation end to end** (STAND-IN, real browser): user B gets 404 on A's project page and clip editor, 404 on A's clip download, empty status; logged-out gets redirect/401; storage: B cannot upload into A's folder, cannot sign A's objects. `npm run test:browser`, `harness/smoke.mjs`.
- **Resumable uploads** (real TUS protocol server, STAND-IN for Supabase): interrupt after chunk 1, new client instance resumes from server offset (no re-create, no re-send), stored bytes SHA-256 identical; fresh token on every request; expired token mid-upload recovers; foreign folder and bad MIME rejected without endless retry. Browser upload via the real UI works. `npm run test:integration`.
- **Worker recovery** (real worker processes): SIGTERM hands the job back immediately with no attempt consumed and a second worker finishes it; SIGKILL leaves the job running until the 45 s+ heartbeat timeout, then another worker completes it (attempt 2); crash-loop ends in failure with refund; stalled "zombie" workers are fenced out. SQL + e2e.
- **FFmpeg rendering**: 9:16 / 1:1 / 16:9 at 480/720/1080 exact sizes, no stretching, blurred-fill for portrait sources, rotated phone video, no-audio sources, H.264/AAC MP4; HTTP range input; caption presets all render. **A/V sync: 0 ms offset** after trim+reframe (flash/beep click track, 3 points). **Fidelity: PSNR 44.1 dB, SSIM 0.995** vs source (fade frames excluded). `npm run test:worker`.
- **Captions**: burned in; appear on the first word's frame (3.00 s expected, 3.00 s measured) and leave at 4.37 s for words ending 4.40 s, for classic, bold-pop and boxed; clip offset applied correctly.
- **Analysis pipeline logic** (mock OpenAI): chunked audio, timestamp stitching, transcript reuse on re-analysis, segment-index to exact-timestamp resolution, rejection of out-of-range/reversed model output, retries, refunds on failure, prompt-injection guard in the system prompt.
- **Editor in a real browser**: loads, Save disabled until changed, preset/nudge enables Save, save triggers a re-render job that completes (render_version increments), download returns a valid MP4. Not browser-tested: trim number inputs, aspect switch, subject slider, caption word editing (logic is unit-tested server side).
- **Security hygiene**: `npm audit` 0 vulnerabilities (root and worker); security headers; open-redirect-proof redirects; ffmpeg input hardening.

## Partially working
- **Transcription provider**: works with any OpenAI-compatible endpoint that returns word timestamps (tested with a fake provider). Default remains `whisper-1`, which OpenAI has announced it will shut down on **2027-02-26**; the announced replacement does not document word timestamps. You must choose a provider (Groq whisper-large-v3-turbo or self-hosted) before then. Estimated-word-timing fallback exists but is opt-in.
- **Subject-aware cropping**: a saliency heuristic, not face/person detection; manual slider exists.
- **Supabase Free plan** caps a single upload at 50 MB; the app allows 2 GB. Large uploads need a paid plan + raised bucket limit.
- **Duplicate project** is hidden (and refused server-side) for video-backed projects.
- **Rate limiting**: per-user caps on active jobs (20) and unfinished uploads (5) and credit charging; no general request rate limiter or CAPTCHA on signup/contact.
- **CSP** not set (needs a nonce setup with Next); other headers are.
- **Orphan files** are prevented for project/video deletion and abandoned uploads; no periodic reconciliation of storage vs DB.

## Missing (not built yet: later phases)
Timeline editor, text/Reddit/Instagram stories, split screen, quiz, AI voiceover (ElevenLabs), AI image generation, video downloader (links), Stripe billing and webhooks, admin dashboard, email notifications, scheduled cleanup of old exports, URL import of source videos. These pages exist as honest "not available yet" placeholders.

## Errors fixed in this audit
1. Next.js 14.2 with critical/high advisories (plus postcss, zod) -> Next 16.5.1 etc.; async cookies/params, `proxy.ts`. 0 vulnerabilities.
2. **Signup never logged users in** when Supabase email confirmation is off (said "check your inbox") -> redirects to dashboard.
3. **Upload died on any error and deleted its own progress**; static token expired on long uploads -> resumable client (`src/lib/uploader.ts`), Resume button, same-file re-selection resumes, token refresh, 401 retry. (Browser test also caught a bug in my first version: `fingerprint: undefined` disabled the upload.)
4. **Open redirects** in login, auth callback and video delete (`//evil.com`, `/\evil.com`) -> shared `safeRedirect`.
5. **FFmpeg input hardening**: protocol whitelist and container allowlist so an uploaded text file posing as a video (concat/HLS) cannot read other files.
6. **Project deletion orphaned storage files** and API deletes could too -> server-side purge; DELETE on projects revoked from users.
7. Project status route used an embedded select that would not work with the new permissions -> two plain queries.
8. **Recovery**: stale window 10 min -> 2 min, configurable; graceful release on SIGTERM; fencing of zombie workers; abandoned-upload sweeper.
9. A failed re-analysis hid the user's existing clips -> they stay usable, error shown.
10. `whisper-1` hard-coded -> provider abstraction with startup warning and doctor check.
11. Abuse caps (active jobs, unfinished uploads); security headers; `poweredByHeader` off.
12. Earlier in this session: credit/queue tables were silently writable-ignored for users -> privileges revoked; cwd race in ffmpeg; boxed-caption colour; crop focus selection; API routes returning 500 when Supabase unset.

Not done / known minor: zod `.finite()` on numeric inputs (inputs already range-checked).

## External services you still need
1. **Supabase** project: run migrations 0001, 0002, 0003; set Auth URL/redirects; decide email confirmation; raise Storage file-size limit (and plan).
2. **OpenAI** key + an analysis model that supports Structured Outputs (`OPENAI_ANALYSIS_MODEL`).
3. **Transcription provider** with word timestamps (Groq key, or self-host) - before 2027-02-26.
4. A host for the **worker** (Docker; ~1 vCPU-2 per concurrent job, fonts included in the image) and for the **web app** (e.g. Vercel).
5. Later phases: ElevenLabs, Stripe, SMTP for custom auth emails.

## Run and test
```
# one-time
npm install && (cd worker && npm install) && (cd harness && npm install)
# real setup
cp .env.example .env.local; cp worker/.env.example worker/.env   # fill in
node --env-file=.env.local scripts/doctor.mjs
node --env-file=worker/.env scripts/doctor.mjs --worker --audio sample.mp3
npm run dev                       # web
cd worker && npm start            # worker (separate terminal / host)
# automated
npm run typecheck && (cd worker && npx tsc --noEmit)
npm run test:sql      # needs a Postgres 16 server (see supabase/tests/README.md)
npm run test:worker
npm run test:integration
npm run test:browser
```
Manual smoke with real keys: sign up -> /clipper -> upload a 2-5 min talking video -> watch progress -> open a clip -> change caption style -> Save & re-render -> download. Then kill the worker mid-analysis and restart it to see the job resume. Upload a file, switch Wi-Fi off mid-way, switch it back: it resumes.
