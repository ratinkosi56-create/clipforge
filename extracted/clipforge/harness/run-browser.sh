#!/usr/bin/env bash
# Full stack in a real browser (Playwright/Chromium): production Next build + real worker + real ffmpeg
# + real Postgres/RLS + Supabase stand-in + mock OpenAI. Run run-integration.sh first (it prepares the DB).
set -euo pipefail
cd "$(dirname "$0")/.."
export PGHOST=${PGHOST:-/tmp} PGPORT=${PGPORT:-5544} PGUSER=${PGUSER:-postgres}
pkill -f "node fake-supabase.mjs" 2>/dev/null || true; pkill -f "mock-openai-server" 2>/dev/null || true; sleep 1
bash supabase/tests/run.sh
PIDS=()
cleanup() { for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null || true; done; for pat in "next start -p 3100" "next-server" "src/index.ts" "mock-openai-server" "node fake-supabase.mjs"; do pkill -f "$pat" 2>/dev/null || true; done; }
trap cleanup EXIT
(cd harness && node fake-supabase.mjs > /tmp/fake-supabase.log 2>&1 & echo $! > /tmp/p1); PIDS+=("$(cat /tmp/p1)")
for i in $(seq 1 30); do curl -sf localhost:54321/__harness/health >/dev/null && break; sleep 0.5; done
KEYS=$(curl -s localhost:54321/__harness/keys)
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SITE_URL=http://127.0.0.1:3100
export NEXT_PUBLIC_SUPABASE_ANON_KEY=$(echo "$KEYS" | python3 -c "import sys,json;print(json.load(sys.stdin)['anon'])")
export SUPABASE_SERVICE_ROLE_KEY=$(echo "$KEYS" | python3 -c "import sys,json;print(json.load(sys.stdin)['service'])")
(cd worker && node --import tsx ../harness/mock-openai-server.ts > /tmp/mock-openai.log 2>&1 & echo $! > /tmp/p2); PIDS+=("$(cat /tmp/p2)")
for i in $(seq 1 30); do grep -q http /tmp/mock-openai.log 2>/dev/null && break; sleep 0.5; done
MOCK=$(head -1 /tmp/mock-openai.log)
[ -f /tmp/e2e-src.mp4 ] || ffmpeg -y -loglevel error -f lavfi -i testsrc2=size=640x360:rate=30:duration=90 -f lavfi -i sine=frequency=440:duration=90 -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest /tmp/e2e-src.mp4
npx next build > /tmp/next-build.log 2>&1 || { tail -20 /tmp/next-build.log; exit 1; }
(npx next start -p 3100 > /tmp/next.log 2>&1 & echo $! > /tmp/p3); PIDS+=("$(cat /tmp/p3)")
(cd worker && SUPABASE_URL=http://127.0.0.1:54321 OPENAI_API_KEY=test-key OPENAI_BASE_URL=$MOCK OPENAI_ANALYSIS_MODEL=m WORKER_POLL_MS=500 WORKER_TMP_DIR=/tmp/cf-e2e-wk WORKER_ID=e2e-worker node --import tsx src/index.ts > /tmp/e2e-worker.log 2>&1 & echo $! > /tmp/p4); PIDS+=("$(cat /tmp/p4)")
for i in $(seq 1 40); do curl -sf -o /dev/null localhost:3100/login && break; sleep 0.5; done
cd harness && SRC=/tmp/e2e-src.mp4 node browser-e2e.cjs
