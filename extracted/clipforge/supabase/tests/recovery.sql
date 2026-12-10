-- Behavioural tests for 0003 (worker restart recovery, safe re-analysis failure, project delete privilege).
\set ON_ERROR_STOP on
begin;
insert into auth.users (id, email) values ('cccccccc-0000-0000-0000-000000000001','c@x.co');
insert into projects (id,user_id,kind) values ('55555555-0000-0000-0000-000000000001','cccccccc-0000-0000-0000-000000000001','auto_clipper');
insert into uploaded_videos (id,user_id,project_id,storage_path,status) values ('66666666-0000-0000-0000-000000000001','cccccccc-0000-0000-0000-000000000001','55555555-0000-0000-0000-000000000001','a/uploads/v/source.mp4','processing');
insert into processing_jobs (id,user_id,type,video_id,project_id,credits_charged) values ('88888888-0000-0000-0000-000000000001','cccccccc-0000-0000-0000-000000000001','analyze_video','66666666-0000-0000-0000-000000000001','55555555-0000-0000-0000-000000000001',10);

-- 1. graceful release hands the job back immediately without consuming an attempt; only the owner can release
do $$ declare j processing_jobs; begin
  select * into j from claim_job('w1', array['analyze_video']);
  assert j.attempts = 1;
  assert release_job(j.id, 'someone-else') = false, 'other worker cannot release';
  assert release_job(j.id, 'w1') = true, 'owner releases';
  select * into j from processing_jobs where id = j.id;
  assert j.status = 'queued' and j.attempts = 0 and j.locked_by is null, 'requeued, attempt refunded';
  select * into j from claim_job('w2', array['analyze_video']);
  assert j.locked_by = 'w2' and j.attempts = 1, 'another worker picks it up at once';
end $$;

-- 2. crashed worker: heartbeat stops -> job recovered after the stale window by ANY worker's poll
do $$ declare j processing_jobs; begin
  update processing_jobs set locked_at = now() - interval '5 min' where id = '88888888-0000-0000-0000-000000000001';
  assert expire_stuck_jobs(120) = 1, 'stale job detected';
  assert (select status from processing_jobs where id='88888888-0000-0000-0000-000000000001') = 'queued';
  select * into j from claim_job('w3', array['analyze_video']);
  assert j.locked_by = 'w3' and j.attempts = 2, 'reclaimed with attempt counted';
  -- fresh heartbeat is NOT recovered
  assert expire_stuck_jobs(120) = 0, 'healthy job untouched';
  -- crash loop: attempts exhausted -> failed + refunded, not retried forever
  update processing_jobs set attempts = max_attempts, locked_at = now() - interval '5 min' where id = j.id;
  assert expire_stuck_jobs(120) = 1;
  assert (select status from processing_jobs where id = j.id) = 'failed', 'crash loop ends in failure';
  assert (select balance from credit_balances where user_id='cccccccc-0000-0000-0000-000000000001') = 40, 'refunded';
end $$;

-- 2b. fencing: a stalled worker whose job was recovered cannot heartbeat, complete or fail it any more
do $$ declare j processing_jobs; begin
  update processing_jobs set status='queued', locked_by=null, locked_at=null, attempts=0 where id='88888888-0000-0000-0000-000000000001';
  select * into j from claim_job('zombie', array['analyze_video']);
  update processing_jobs set locked_at = now() - interval '5 min' where id = j.id;
  perform expire_stuck_jobs(120);
  select * into j from claim_job('healthy', array['analyze_video']);
  assert j.locked_by = 'healthy';
  assert touch_job(j.id, 50, 'x', 'zombie') = false, 'zombie heartbeat rejected';
  assert complete_job(j.id, 'zombie') = false, 'zombie cannot complete';
  assert fail_job(j.id, 'zombie says fail', false, 'zombie') = 'lost', 'zombie cannot fail';
  assert (select status from processing_jobs where id = j.id) = 'running', 'job untouched by zombie';
  assert touch_job(j.id, 60, 'y', 'healthy') = true and complete_job(j.id, 'healthy') = true, 'owner can finish';
end $$;

-- 3. failed RE-analysis keeps existing clips and keeps the project usable
insert into generated_clips (id,user_id,project_id,source_video_id,start_seconds,end_seconds,title,status) values ('77777777-0000-0000-0000-000000000001','cccccccc-0000-0000-0000-000000000001','55555555-0000-0000-0000-000000000001','66666666-0000-0000-0000-000000000001',10,40,'c','ready');
insert into processing_jobs (id,user_id,type,video_id,project_id,credits_charged) values ('88888888-0000-0000-0000-000000000009','cccccccc-0000-0000-0000-000000000001','analyze_video','66666666-0000-0000-0000-000000000001','55555555-0000-0000-0000-000000000001',0);
do $$ begin
  perform mark_job_failed('88888888-0000-0000-0000-000000000009', 'openai down');
  assert (select status from uploaded_videos where id='66666666-0000-0000-0000-000000000001') = 'ready', 'video stays usable';
  assert (select error from uploaded_videos where id='66666666-0000-0000-0000-000000000001') like 'Re-analysis failed%', 'error shown';
  assert (select status from projects where id='55555555-0000-0000-0000-000000000001') = 'completed';
end $$;

-- 4. users cannot delete projects through the API (the app deletes server-side so files are removed too)
set local role authenticated;
set local request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000001';
do $$ declare ok boolean := false; begin
  begin delete from projects; exception when insufficient_privilege then ok := true; end;
  assert ok, 'authenticated cannot delete projects';
  ok := false; begin perform release_job('88888888-0000-0000-0000-000000000001','x'); exception when insufficient_privilege then ok := true; end;
  assert ok, 'users cannot release jobs';
end $$;
rollback;
\echo RECOVERY TESTS PASSED
