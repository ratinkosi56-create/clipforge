#!/usr/bin/env bash
# Rebuilds a scratch database and runs the SQL tests. Needs a Postgres on $PGHOST/$PGPORT.
set -euo pipefail
cd "$(dirname "$0")/.."
export PGHOST=${PGHOST:-/tmp} PGPORT=${PGPORT:-5544} PGUSER=${PGUSER:-postgres}
psql -q -d postgres -c "drop database if exists cf_test" -c "create database cf_test"
P="psql -q -v ON_ERROR_STOP=1 -d cf_test"
$P -c "drop role if exists anon" -c "drop role if exists authenticated" -c "drop role if exists service_role" 2>/dev/null || true
$P -f tests/stub.sql && $P -f migrations/0001_init.sql && $P -f migrations/0002_clipping_engine.sql && $P -f migrations/0003_hardening.sql
$P -f tests/queue_and_rls.sql && $P -f tests/recovery.sql
