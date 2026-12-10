-- 0003_hardening: worker-restart recovery, safer failure handling, server-side project deletion.

-- A worker that is shutting down hands its job straight back (no attempt is consumed, no waiting for the stale timeout).
create or replace function release_job(p_id uuid, p_worker text)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update processing_jobs
     set status = 'queued', locked_at = null, locked_by = null, run_after = now(),
         attempts = greatest(attempts - 1, 0), error = 'Worker restarted; resuming'
   where id = p_id and status = 'running' and locked_by = p_worker;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- Recovers jobs whose worker vanished (crash, OOM, host reboot). Called by every worker on every poll
-- and exposed separately so it can also be run by a cron / health check.
create or replace function expire_stuck_jobs(p_stale_seconds int default 120)
returns int language plpgsql security definer set search_path = public as $$
declare s record; n int := 0;
begin
  for s in
    select id, attempts, max_attempts from processing_jobs
     where status = 'running' and locked_at < now() - make_interval(secs => p_stale_seconds)
     for update skip locked
  loop
    n := n + 1;
    if s.attempts >= s.max_attempts then
      perform mark_job_failed(s.id, 'Processing stopped unexpectedly too many times');
    else
      update processing_jobs set status = 'queued', locked_at = null, locked_by = null,
             run_after = now(), error = 'Worker stopped responding; retrying' where id = s.id;
    end if;
  end loop;
  return n;
end $$;

-- claim_job: same contract as before; stale recovery now delegates to expire_stuck_jobs and defaults to 120 s
-- (the worker heartbeats every 20 s, so 120 s tolerates several missed beats but recovers in minutes, not tens of minutes).
create or replace function claim_job(p_worker text, p_types text[], p_stale_seconds int default 120)
returns setof processing_jobs language plpgsql security definer set search_path = public as $$
declare j processing_jobs;
begin
  perform expire_stuck_jobs(p_stale_seconds);
  select * into j from processing_jobs
   where status = 'queued' and run_after <= now() and type = any (p_types)
   order by priority desc, created_at
   for update skip locked limit 1;
  if not found then return; end if;
  update processing_jobs
     set status = 'running', attempts = attempts + 1, locked_at = now(), locked_by = p_worker,
         started_at = coalesce(started_at, now()), error = null
   where id = j.id returning * into j;
  return next j;
end $$;

-- A failed RE-analysis must not hide clips the user already has: keep them, surface the error on the video.
create or replace function mark_job_failed(p_id uuid, p_error text)
returns void language plpgsql security definer set search_path = public as $$
declare j processing_jobs; has_clips boolean := false; proj uuid;
begin
  select * into j from processing_jobs where id = p_id for update;
  if not found then return; end if;

  update processing_jobs set status = 'failed', error = p_error, finished_at = now(),
         locked_at = null, locked_by = null where id = p_id;

  if j.credits_charged > 0 then
    update credit_balances set balance = balance + j.credits_charged, updated_at = now() where user_id = j.user_id;
    insert into credit_transactions (user_id, amount, reason, ref_id) values (j.user_id, j.credits_charged, 'refund_failed_job', j.id);
    update processing_jobs set credits_charged = 0 where id = p_id;
  end if;

  if j.type = 'analyze_video' and j.video_id is not null then
    select project_id into proj from uploaded_videos where id = j.video_id;
    select exists (select 1 from generated_clips where source_video_id = j.video_id and status = 'ready') into has_clips;
    if has_clips then
      update uploaded_videos set status = 'ready', error = 'Re-analysis failed: ' || p_error where id = j.video_id;
      update projects set status = 'completed' where id = proj;
    else
      update uploaded_videos set status = 'failed', error = p_error where id = j.video_id;
      update projects set status = 'failed' where id = proj;
    end if;
  elsif j.type = 'render_clip' and j.clip_id is not null then
    update generated_clips set status = 'failed', error = p_error where id = j.clip_id;
  elsif j.type = 'export_clip' and j.export_id is not null then
    update exports set status = 'failed', error = p_error where id = j.export_id;
  end if;
end $$;

revoke all on function release_job(uuid, text), expire_stuck_jobs(int), claim_job(text, text[], int) from public, anon, authenticated;
grant execute on function release_job(uuid, text), expire_stuck_jobs(int), claim_job(text, text[], int) to service_role;

-- Projects own storage files that the database cannot delete. Deleting through the API would orphan them,
-- so users can no longer delete projects directly; the app deletes via a server action that removes files first.
revoke delete on projects from authenticated, anon;

-- Per-user cap on in-flight work (anti-abuse). Raised by plan later; enforced by the app and by this helper.
create or replace function active_job_count(p_user uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from processing_jobs where user_id = p_user and status in ('queued', 'running');
$$;
revoke all on function active_job_count(uuid) from public, anon, authenticated;
grant execute on function active_job_count(uuid) to service_role;

-- ---------- Fencing: only the worker that currently holds the lock may heartbeat / finish / fail a job ----------
-- If a worker stalls past the stale timeout, its job is recovered by another worker. When the stalled one wakes up
-- its heartbeat now returns false (it aborts) and its complete/fail calls are ignored, so two workers never race
-- on the same job's rows. p_worker defaults to null = unfenced (old behaviour) for backward compatibility.
drop function if exists touch_job(uuid, int, text);
drop function if exists complete_job(uuid);
drop function if exists fail_job(uuid, text, boolean);

create or replace function touch_job(p_id uuid, p_progress int, p_stage text, p_worker text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update processing_jobs set locked_at = now(), progress = greatest(0, least(100, p_progress)), stage = p_stage
   where id = p_id and status = 'running' and (p_worker is null or locked_by = p_worker);
  get diagnostics n = row_count;
  return n > 0;
end $$;

create or replace function complete_job(p_id uuid, p_worker text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update processing_jobs set status = 'succeeded', progress = 100, stage = 'done', finished_at = now(),
         locked_at = null, locked_by = null, error = null
   where id = p_id and status = 'running' and (p_worker is null or locked_by = p_worker);
  get diagnostics n = row_count;
  return n > 0;
end $$;

create or replace function fail_job(p_id uuid, p_error text, p_retryable boolean default true, p_worker text default null)
returns text language plpgsql security definer set search_path = public as $$
declare j processing_jobs;
begin
  select * into j from processing_jobs where id = p_id for update;
  if not found then return 'gone'; end if;
  if p_worker is not null and (j.status <> 'running' or j.locked_by is distinct from p_worker) then return 'lost'; end if;
  if p_retryable and j.attempts < j.max_attempts then
    update processing_jobs set status = 'queued', error = p_error, locked_at = null, locked_by = null,
           run_after = now() + make_interval(secs => 30 * j.attempts) where id = p_id;
    return 'retry';
  end if;
  perform mark_job_failed(p_id, p_error);
  return 'failed';
end $$;

revoke all on function touch_job(uuid, int, text, text), complete_job(uuid, text), fail_job(uuid, text, boolean, text) from public, anon, authenticated;
grant execute on function touch_job(uuid, int, text, text), complete_job(uuid, text), fail_job(uuid, text, boolean, text) to service_role;
