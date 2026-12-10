#!/usr/bin/env bash
# Rebuilds the scratch DB from the REAL migrations, starts the local Supabase stand-in, then runs:
#   smoke (RLS/storage isolation) + resumable-upload tests + real-worker crash/restart tests.
# Needs: PostgreSQL 16 server running (PGHOST/PGPORT/PGUSER, default socket /tmp port 5544 user postgres), ffmpeg, node 22.
set -euo pipefail
cd "$(dirname "$0")/.."
export PGHOST=${PGHOST:-/tmp} PGPORT=${PGPORT:-5544} PGUSER=${PGUSER:-postgres}
pkill -f "node fake-supabase.mjs" 2>/dev/null || true; sleep 1
bash supabase/tests/run.sh
(cd harness && node fake-supabase.mjs > /tmp/fake-supabase.log 2>&1 & echo $! > /tmp/fake-supabase.pid)
trap 'kill $(cat /tmp/fake-supabase.pid) 2>/dev/null || true' EXIT
for i in $(seq 1 30); do curl -sf localhost:54321/__harness/health >/dev/null && break; sleep 0.5; done
(cd harness && node smoke.mjs)
(cd worker && node --import tsx --test ../harness/resume.test.ts ../harness/e2e-worker.test.ts)
