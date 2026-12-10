# ClipForge setup

Two programs run together:

| Program | Where | What it does |
|---|---|---|
| **Web app** (Next.js, this folder) | Vercel / any Node host / `npm run dev` | Site, dashboard, uploads, editor, downloads |
| **Worker** (`worker/`) | A server with FFmpeg (Docker image provided) | Picks jobs from the database queue: analysis, clip rendering, exports |

They never talk to each other directly. The web app writes jobs to Supabase; the worker claims them.
Users can close the browser while a video processes; results are there when they return.

## 1. Supabase (required)
1. Create a project at supabase.com.
2. SQL editor: run, in order, `supabase/migrations/0001_init.sql`, then `0002_clipping_engine.sql`, then `0003_hardening.sql`.
3. Project Settings > API: copy the URL, anon key and service role key.
4. Authentication > URL Configuration: site URL `http://localhost:3000`, redirect `http://localhost:3000/auth/callback`.
5. Google login (optional): Authentication > Providers > Google.
6. **Upload size limit.** The migration sets the `videos` bucket limit to 2 GB, but Supabase also has a *global* upload limit
   (Storage settings). The free plan caps it at 50 MB; paid plans can raise it. Set `NEXT_PUBLIC_MAX_UPLOAD_MB` to match.
7. Make yourself admin (later phases): `insert into admin_roles (user_id) values ('<your auth.users id>');`

## 2. Web app
```
npm install
cp .env.example .env.local   # fill in the Supabase values
npm run dev
```
`SUPABASE_SERVICE_ROLE_KEY` is read only by server code (`src/lib/supabase/admin.ts`, marked `server-only`).
It is not in any browser bundle (checked after the build).

## 3. Worker
### Required configuration (`worker/.env`, see `worker/.env.example`)
| Variable | Notes |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Same project as the web app. Keep the key secret. |
| `OPENAI_API_KEY` | platform.openai.com. Used for transcription and moment selection. |
| `OPENAI_ANALYSIS_MODEL` | **You must choose this.** Any chat model that supports Structured Outputs (`json_schema`). See your OpenAI dashboard for current model names. |
| `OPENAI_TRANSCRIBE_MODEL` | Default `whisper-1`. Word-level timestamps (needed for word-by-word captions) are documented as `whisper-1` only. |

> **Heads-up:** OpenAI's speech-to-text docs state that `whisper-1` shuts down on **2027-02-26**. Before then, ClipForge needs a
> replacement transcription provider that returns word timestamps. The transcription call is isolated in `worker/src/openai.ts`.

If the OpenAI settings are missing, analysis jobs fail immediately with a clear message and the credits are refunded automatically.
Rendering and exporting existing clips needs no OpenAI access.

### Run locally
Needs Node 22+ and FFmpeg with libass (`ffmpeg -filters | grep ass`) plus the fonts Montserrat, Inter, Roboto, Open Sans.
```
cd worker && npm install && cp .env.example .env
set -a; . ./.env; set +a
npm start
```
### Deploy (Docker)
```
cd worker
docker build -t clipforge-worker .
docker run -d --restart unless-stopped --env-file .env clipforge-worker
```
Any host that runs containers works (Fly.io, Railway, a VPS, ECS). The image installs FFmpeg and the caption fonts.
- Sizing: FFmpeg is CPU-bound. Start with 2 vCPU / 2 GB per worker at `WORKER_CONCURRENCY=1`.
- Scale out by running more worker containers. The queue uses `FOR UPDATE SKIP LOCKED`, so workers never take the same job.
- Crash safety: a job whose worker stops heartbeating for 10 minutes is re-queued automatically (up to 3 attempts), then failed with its credits refunded.
- Storage egress: the worker streams the source from Supabase with HTTP range requests instead of downloading it, so rendering a 30-second clip from a 2 GB file is cheap.

## 4. How a video flows through the system
1. Browser asks `prepareUpload` (validates type/size/credits, creates project + video row).
2. Browser uploads straight to Supabase Storage using resumable (tus) 6 MB chunks with retries. Progress is shown.
3. `completeUpload` verifies the file exists with the right size, then charges 10 credits and queues an `analyze_video` job.
4. Worker: probe, thumbnail, extract audio in 10-minute chunks, transcribe (word + segment timestamps), send numbered transcript segments to the model.
5. The model returns **segment numbers**, never timestamps. Code converts them to exact times from the transcript, snaps to whole sentences,
   enforces your min/max length, rejects invalid output, removes overlaps and keeps the highest scores.
6. One `render_clip` job per clip: cut, reframe (crop or blurred fill, never stretch), burn captions, fade in/out, H.264/AAC MP4, upload.
7. Editing a clip bumps its version and re-renders (free). Exports render again at the chosen resolution, with or without captions.
8. Downloads go through authenticated routes that hand out 60-second signed URLs.

Credits: first analysis 10, re-analysis of an already transcribed video 3, rendering/exports free. Failed runs are refunded automatically.
Plan rules enforced on export: free plan max 720p; monthly export caps from the `plans` table.

## 4b. Reliability behaviour (tested)
- **Uploads resume.** The browser uses the TUS protocol in 6 MB chunks with a fresh access token on every request. After a network drop it retries automatically; after an error it shows **Resume upload**; after closing the tab, choosing the *same file* again continues from the server's offset (no new credits, no new project). Unfinished uploads older than 24 h are deleted by the worker.
- **Worker restart.** On `SIGTERM` (deploys, `docker stop`) the worker lets jobs finish for `WORKER_SHUTDOWN_GRACE_MS`, then hands the rest straight back to the queue (no attempt used). After a crash/OOM/power loss another worker takes the job over once its heartbeat is `WORKER_STALE_SECONDS` old. A job that keeps crashing workers ends as *failed* after 3 attempts and the credits are refunded. A stalled worker whose job was taken over can no longer touch it (fencing).
- **A failed re-analysis keeps your existing clips.**
- **Projects are deleted by the server only** (so storage files are removed with them).

## 4c. Transcription provider (important)
OpenAI has announced `whisper-1` and the `gpt-4o-transcribe` family shut down on **2027-02-26**, and the announced replacement does not document word timestamps. ClipForge therefore talks to any OpenAI-compatible transcription endpoint (`TRANSCRIBE_*` variables in `worker/.env.example`). Use `node scripts/doctor.mjs --worker --audio sample.mp3` to confirm your provider returns word timestamps before switching.

## 4d. Doctor (run this first with your real keys)
```
node --env-file=.env.local scripts/doctor.mjs               # web app variables, DB, migrations, bucket, TUS
node --env-file=worker/.env scripts/doctor.mjs --worker     # + OpenAI/transcription provider, ffmpeg, libass, fonts
```
Apply migrations **0001, 0002, 0003** in order (SQL editor or `supabase db push`).

## 5. Tests
```
cd worker && npm test                       # 35 tests: captions, geometry, clip selection, real FFmpeg renders, full pipeline
PGHOST=/tmp PGPORT=5544 bash supabase/tests/run.sh   # migrations + queue + RLS against a scratch Postgres
```
See "What was and wasn't tested" in the Phase 3 summary for the honest scope.

### Test commands
```
npm run typecheck && (cd worker && npx tsc --noEmit)
npm run test:sql          # real PostgreSQL: migrations, queue, credits, RLS, recovery   (needs a Postgres 16 server, see supabase/tests/README.md)
npm run test:worker       # ffmpeg rendering, captions, A/V sync, PSNR/SSIM, pipeline with a mock OpenAI (45 tests)
npm run test:integration  # + resumable uploads against a real TUS server, real worker SIGTERM/SIGKILL recovery
npm run test:browser      # + production Next build, real worker, Chromium: signup, upload, editor, download, cross-user isolation
```
`test:integration` and `test:browser` use a local stand-in for the Supabase HTTP APIs (harness/fake-supabase.mjs) on top of a real Postgres with the real migrations and RLS. They prove the application logic, not Supabase's own services, and they use a mock OpenAI server, so they say nothing about real transcription accuracy or clip quality.

## 6. Known limitations
- **Not run against a real Supabase project or the real OpenAI API.** Everything else was exercised; see the summary.
- Resumable upload survives network drops, but not closing the tab: the partial upload is cleaned up and must be restarted.
- Subject positioning is a heuristic (visual activity), not face detection, and is fixed per clip rather than tracking motion. Manual slider overrides it.
- Source files that browsers can't decode are still processed (FFmpeg handles them), but the local preview before upload may not play.
- No per-user storage quota yet; storage usage is shown on the dashboard.
- Tools other than Auto Clipper (stories, voiceover, images, split-screen, timeline editor, billing checkout, admin) are still pending phases.
