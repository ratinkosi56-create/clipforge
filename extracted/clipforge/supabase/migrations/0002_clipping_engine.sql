-- ClipForge phase 3: clipping engine.
-- Adds transcripts, exports, a reliable job queue (SKIP LOCKED, retries, stale-lock recovery,
-- credit refunds) and tighter storage policies. Run after 0001_init.sql.

create type video_status as enum ('uploading', 'uploaded', 'processing', 'ready', 'failed');
create type clip_status as enum ('pending', 'rendering', 'ready', 'failed');
create type export_status as enum ('queued', 'rendering', 'ready', 'failed');

-- ---------- Uploaded videos ----------
alter table uploaded_videos
  add column status video_status not null default 'uploading',
  add column width int,
  add column height int,
  add column mime_type text,
  add column thumbnail_path text,
  add column error text,
  add column analysis_settings jsonb not null default '{}',
  add column updated_at timestamptz not null default now();

create trigger trg_videos_touch before update on uploaded_videos for each row execute function touch_updated_at();
create index on uploaded_videos (user_id, created_at desc);

-- ---------- Transcripts ----------
create table transcripts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  video_id uuid not null unique references uploaded_videos (id) on delete cascade,
  language text,
  duration_seconds numeric,
  full_text text not null default '',
  segments jsonb not null default '[]',   -- [{start,end,text}]
  words jsonb not null default '[]',      -- [{word,start,end}]
  model text,
  created_at timestamptz not null default now()
);

-- ---------- Generated clips ----------
alter table generated_clips
  add column status clip_status not null default 'pending',
  add column rank int,
  add column reason text,
  add column category text,
  add column aspect_ratio text not null default '9:16' check (aspect_ratio in ('9:16', '16:9', '1:1')),
  add column captions_enabled boolean not null default true,
  add column caption_style jsonb not null default '{}',
  add column caption_words jsonb,            -- editable copy of the words inside the clip
  add column caption_offset_ms int not null default 0 check (caption_offset_ms between -2000 and 2000),
  add column focus_x numeric check (focus_x is null or focus_x between 0 and 1), -- null = automatic
  add column render_version int not null default 0,
  add column error text,
  add column updated_at timestamptz not null default now(),
  add constraint clip_range_valid check (start_seconds is null or end_seconds > start_seconds);

create trigger trg_clips_touch before update on generated_clips for each row execute function touch_updated_at();
create index on generated_clips (project_id, rank);

-- ---------- Exports ----------
create table exports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  clip_id uuid not null references generated_clips (id) on delete cascade,
  resolution int not null check (resolution in (480, 720, 1080)),
  aspect_ratio text not null check (aspect_ratio in ('9:16', '16:9', '1:1')),
  captions boolean not null,
  status export_status not null default 'queued',
  filename text,
  storage_path text,
  size_bytes bigint,
  error text,
  created_at timestamptz not null default now()
);
create index on exports (user_id, created_at desc);
create index on exports (clip_id);

-- ---------- Job queue ----------
alter table processing_jobs
  add column video_id uuid references uploaded_videos (id) on delete cascade,
  add column clip_id uuid references generated_clips (id) on delete cascade,
  add column export_id uuid references exports (id) on delete cascade,
  add column attempts int not null default 0,
  add column max_attempts int not null default 3,
  add column run_after timestamptz not null default now(),
  add column priority int not null default 0,
  add column locked_at timestamptz,
  add column locked_by text,
  add column stage text,
  add column credits_charged int not null default 0,
  add constraint job_type_valid check (type in ('analyze_video', 'render_clip', 'export_clip'));

drop index if exists processing_jobs_status_created_at_idx;
create index processing_jobs_queue_idx on processing_jobs (status, priority desc, created_at) where status = 'queued';

-- Marks a job permanently failed, fails the owning row and refunds charged credits (once).
create or replace function mark_job_failed(p_id uuid, p_error text)
returns void language plpgsql security definer set search_path = public as $$
declare j processing_jobs;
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
    update uploaded_videos set status = 'failed', error = p_error where id = j.video_id;
    update projects set status = 'failed' where id = (select project_id from uploaded_videos where id = j.video_id);
  elsif j.type = 'render_clip' and j.clip_id is not null then
    update generated_clips set status = 'failed', error = p_error where id = j.clip_id;
  elsif j.type = 'export_clip' and j.export_id is not null then
    update exports set status = 'failed', error = p_error where id = j.export_id;
  end if;
end $$;

-- Atomically claims the next runnable job. Recovers jobs whose worker stopped heartbeating.
create or replace function claim_job(p_worker text, p_types text[], p_stale_seconds int default 600)
returns setof processing_jobs language plpgsql security definer set search_path = public as $$
declare j processing_jobs; s record;
begin
  for s in
    select id, attempts, max_attempts from processing_jobs
     where status = 'running' and locked_at < now() - make_interval(secs => p_stale_seconds)
     for update skip locked
  loop
    if s.attempts >= s.max_attempts then
      perform mark_job_failed(s.id, 'Worker stopped responding');
    else
      update processing_jobs set status = 'queued', locked_at = null, locked_by = null,
             run_after = now(), error = 'Worker stopped responding; retrying' where id = s.id;
    end if;
  end loop;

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

-- Heartbeat + progress. Returns false when the job no longer exists or is no longer running
-- (deleted by the user, cancelled), so the worker can stop early.
create or replace function touch_job(p_id uuid, p_progress int, p_stage text)
returns boolean language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  update processing_jobs set locked_at = now(), progress = greatest(0, least(100, p_progress)), stage = p_stage
   where id = p_id and status = 'running';
  get diagnostics ok = row_count;
  return ok;
end $$;

create or replace function complete_job(p_id uuid)
returns void language sql security definer set search_path = public as $$
  update processing_jobs set status = 'succeeded', progress = 100, stage = 'done', finished_at = now(),
         locked_at = null, locked_by = null, error = null where id = p_id;
$$;

-- Failure with automatic retry and linear backoff; permanent failure after max_attempts.
-- Pass p_retryable = false for errors a retry cannot fix (bad file, refused content).
create or replace function fail_job(p_id uuid, p_error text, p_retryable boolean default true)
returns text language plpgsql security definer set search_path = public as $$
declare j processing_jobs;
begin
  select * into j from processing_jobs where id = p_id for update;
  if not found then return 'gone'; end if;
  if p_retryable and j.attempts < j.max_attempts then
    update processing_jobs set status = 'queued', error = p_error, locked_at = null, locked_by = null,
           run_after = now() + make_interval(secs => 30 * j.attempts) where id = p_id;
    return 'retry';
  end if;
  perform mark_job_failed(p_id, p_error);
  return 'failed';
end $$;

revoke all on function mark_job_failed(uuid, text) from public, anon, authenticated;
revoke all on function claim_job(text, text[], int) from public, anon, authenticated;
revoke all on function touch_job(uuid, int, text) from public, anon, authenticated;
revoke all on function complete_job(uuid) from public, anon, authenticated;
revoke all on function fail_job(uuid, text, boolean) from public, anon, authenticated;
grant execute on function mark_job_failed(uuid, text), claim_job(text, text[], int), touch_job(uuid, int, text),
  complete_job(uuid), fail_job(uuid, text, boolean), spend_credits(uuid, int, text, uuid) to service_role;

-- ---------- Row-level security ----------
alter table transcripts enable row level security;
alter table exports enable row level security;

create policy "transcripts own read" on transcripts for select using (user_id = auth.uid() or is_admin());
create policy "exports own read" on exports for select using (user_id = auth.uid() or is_admin());

-- Videos and clips: users read their own rows. Writes that matter (status, paths, job creation)
-- go through server code with the service role after validation. Users may only rename clips.
drop policy "videos own all" on uploaded_videos;
create policy "videos own read" on uploaded_videos for select using (user_id = auth.uid() or is_admin());

drop policy "clips own all" on generated_clips;
create policy "clips own read" on generated_clips for select using (user_id = auth.uid() or is_admin());
create policy "clips own rename" on generated_clips for update using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke insert, update, delete on generated_clips from authenticated;
grant update (title) on generated_clips to authenticated;

-- ---------- Storage ----------
-- Layout: {user_id}/uploads/{video_id}/source.ext, {user_id}/thumbs/*, {user_id}/clips/*, {user_id}/exports/*
update storage.buckets
   set file_size_limit = 2147483648,
       allowed_mime_types = array['video/mp4', 'video/quicktime', 'video/webm', 'video/x-matroska',
                                  'video/x-m4v', 'video/x-msvideo', 'video/mpeg', 'video/mp2t', 'image/jpeg']
 where id = 'videos';

drop policy if exists "videos own objects" on storage.objects;
create policy "videos own read" on storage.objects for select
  using (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "videos own upload" on storage.objects for insert
  with check (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text
              and (storage.foldername(name))[2] = 'uploads');
-- Deletes of stored files happen server-side (service role) together with the database rows.

-- ---------- Defence in depth ----------
-- Money, queue and pipeline tables are written only by server code (service role).
-- RLS already has no write policies for these; revoking the privilege makes that explicit.
revoke insert, update, delete on credit_balances, credit_transactions, payments, subscriptions,
  processing_jobs, exports, transcripts, uploaded_videos, usage_events, plans from authenticated, anon;

-- Atomic credit grant (refunds, top-ups). Server-side only.
create or replace function grant_credits(p_user uuid, p_amount int, p_reason text, p_ref uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare new_balance int;
begin
  if p_amount <= 0 then raise exception 'amount must be positive'; end if;
  update credit_balances set balance = balance + p_amount, updated_at = now() where user_id = p_user returning balance into new_balance;
  if new_balance is null then raise exception 'no credit balance for user'; end if;
  insert into credit_transactions (user_id, amount, reason, ref_id) values (p_user, p_amount, p_reason, p_ref);
  return new_balance;
end $$;
revoke all on function grant_credits(uuid, int, text, uuid) from public, anon, authenticated;
grant execute on function grant_credits(uuid, int, text, uuid) to service_role;
