Tests for the SQL migrations. They run on plain PostgreSQL with minimal stand-ins for Supabase's `auth` and `storage` schemas (`stub.sql`, test only).
`run.sh` rebuilds a scratch database, applies both migrations and runs `queue_and_rls.sql`: priority/FIFO claiming, retries with backoff,
permanent failure with refund-once, stale-lock recovery, cancellation heartbeat, credit guards, and RLS/privilege checks as an authenticated user.
These do not replace testing against a real Supabase project (policies on `storage.objects` are only stubbed here).
