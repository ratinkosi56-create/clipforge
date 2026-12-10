-- Behavioural tests for 0001 + 0002. Run against a scratch database (see supabase/tests/README).
\set ON_ERROR_STOP on
begin;
insert into auth.users (id, email) values ('aaaaaaaa-0000-0000-0000-000000000001','a@x.co'), ('bbbbbbbb-0000-0000-0000-000000000002','b@x.co');

do $$ begin
  assert (select balance from credit_balances where user_id='aaaaaaaa-0000-0000-0000-000000000001') = 30, 'signup grants 30 credits';
end $$;

-- fixtures
insert into projects (id,user_id,kind) values ('11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','auto_clipper');
insert into uploaded_videos (id,user_id,project_id,storage_path,status) values ('22222222-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001','a/uploads/v/source.mp4','processing');
insert into generated_clips (id,user_id,project_id,source_video_id,start_seconds,end_seconds,title) values ('33333333-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001','22222222-0000-0000-0000-000000000001',10,40,'c');

-- 1. priority order, FIFO inside a priority
insert into processing_jobs (id,user_id,type,video_id,priority,created_at,credits_charged) values
 ('44444444-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','analyze_video','22222222-0000-0000-0000-000000000001',0, now()-interval '2 min', 10),
 ('44444444-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000001','render_clip','22222222-0000-0000-0000-000000000001',0, now()-interval '1 min', 0),
 ('44444444-0000-0000-0000-000000000003','bbbbbbbb-0000-0000-0000-000000000002','render_clip',null,10, now(), 0);
update processing_jobs set clip_id='33333333-0000-0000-0000-000000000001' where id in ('44444444-0000-0000-0000-000000000002','44444444-0000-0000-0000-000000000003');

do $$ declare j processing_jobs; begin
  select * into j from claim_job('w1', array['analyze_video','render_clip','export_clip']);
  assert j.id = '44444444-0000-0000-0000-000000000003', 'higher priority first';
  assert j.status='running' and j.attempts=1 and j.locked_by='w1', 'claimed state';
  select * into j from claim_job('w1', array['analyze_video']);
  assert j.id = '44444444-0000-0000-0000-000000000001', 'type filter + FIFO';
  select * into j from claim_job('w1', array['analyze_video']);
  assert j.id is null, 'nothing left for analyze';
end $$;

-- 2. retry with backoff, then permanent failure refunds credits once and fails the video/project
do $$ declare r text; j processing_jobs; begin
  r := fail_job('44444444-0000-0000-0000-000000000001','boom');
  assert r='retry', 'first failure retries';
  select * into j from processing_jobs where id='44444444-0000-0000-0000-000000000001';
  assert j.status='queued' and j.run_after > now(), 'backoff scheduled';
  assert (select count(*) from claim_job('w1', array['analyze_video']))=0, 'not claimable during backoff';
  update processing_jobs set run_after = now() where id=j.id;
  perform claim_job('w1', array['analyze_video']);           -- attempt 2
  assert fail_job(j.id,'boom2')='retry';
  update processing_jobs set run_after = now() where id=j.id;
  perform claim_job('w1', array['analyze_video']);           -- attempt 3 = max
  assert fail_job(j.id,'boom3')='failed', 'fails after max attempts';
  assert (select status from uploaded_videos where id='22222222-0000-0000-0000-000000000001')='failed', 'video failed';
  assert (select status from projects where id='11111111-0000-0000-0000-000000000001')='failed', 'project failed';
  assert (select balance from credit_balances where user_id='aaaaaaaa-0000-0000-0000-000000000001')=40, 'refund applied';
  perform mark_job_failed(j.id,'again');
  assert (select balance from credit_balances where user_id='aaaaaaaa-0000-0000-0000-000000000001')=40, 'refund not repeated';
end $$;

-- 3. non-retryable errors fail immediately
do $$ declare j processing_jobs; begin
  update processing_jobs set status='queued', attempts=0, locked_at=null where id='44444444-0000-0000-0000-000000000002';
  select * into j from claim_job('w1', array['render_clip']);
  assert fail_job(j.id,'bad file', false)='failed';
  assert (select status from generated_clips where id='33333333-0000-0000-0000-000000000001')='failed', 'clip failed';
end $$;

-- 4. stale lock recovery
do $$ declare j processing_jobs; begin
  insert into processing_jobs (id,user_id,type,status,attempts,locked_at,locked_by,clip_id)
   values ('44444444-0000-0000-0000-000000000009','aaaaaaaa-0000-0000-0000-000000000001','render_clip','running',1, now()-interval '20 min','dead','33333333-0000-0000-0000-000000000001');
  select * into j from claim_job('w2', array['render_clip']);
  assert j.id='44444444-0000-0000-0000-000000000009' and j.attempts=2 and j.locked_by='w2', 'stale job re-claimed by another worker';
  update processing_jobs set locked_at = now()-interval '20 min', attempts=3 where id=j.id;
  perform claim_job('w2', array['render_clip']);
  assert (select status from processing_jobs where id=j.id)='failed', 'stale job at max attempts fails';
end $$;

-- 5. heartbeat reports a deleted/cancelled job
do $$ begin
  insert into processing_jobs (id,user_id,type,status,locked_at) values ('44444444-0000-0000-0000-00000000000a','aaaaaaaa-0000-0000-0000-000000000001','analyze_video','running',now());
  assert touch_job('44444444-0000-0000-0000-00000000000a', 50, 'transcribing') = true;
  update processing_jobs set status='cancelled' where id='44444444-0000-0000-0000-00000000000a';
  assert touch_job('44444444-0000-0000-0000-00000000000a', 60, 'x') = false, 'cancelled job tells the worker to stop';
  assert touch_job(gen_random_uuid(), 1, 'x') = false;
end $$;

-- 6. spend_credits guard
do $$ declare ok boolean := false; begin
  perform spend_credits('aaaaaaaa-0000-0000-0000-000000000001', 10, 'analysis');
  assert (select balance from credit_balances where user_id='aaaaaaaa-0000-0000-0000-000000000001')=30;
  begin perform spend_credits('aaaaaaaa-0000-0000-0000-000000000001', 999, 'x'); exception when others then ok := true; end;
  assert ok, 'insufficient credits rejected';
end $$;

-- 6b. grant_credits
do $$ declare ok boolean := false; begin
  perform grant_credits('aaaaaaaa-0000-0000-0000-000000000001', 5, 'refund_test');
  assert (select balance from credit_balances where user_id='aaaaaaaa-0000-0000-0000-000000000001')=35, 'grant adds credits';
  begin perform grant_credits('aaaaaaaa-0000-0000-0000-000000000001', -5, 'x'); exception when others then ok := true; end;
  assert ok, 'negative grant rejected';
end $$;

-- 7. concurrency: two sessions claiming at once never get the same job is covered by the shell script.
commit;

-- 8. RLS / privileges as an authenticated user
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
do $$ declare ok boolean; begin
  assert (select count(*) from uploaded_videos) = 0, 'B cannot see A videos';
  assert (select count(*) from generated_clips) = 0, 'B cannot see A clips';
  assert (select count(*) from processing_jobs where user_id <> auth.uid()) = 0, 'B cannot see A jobs';
  ok := false; begin perform claim_job('evil', array['render_clip']); exception when insufficient_privilege then ok := true; end;
  assert ok, 'users cannot claim jobs';
  ok := false; begin perform spend_credits(auth.uid(), 1, 'x'); exception when insufficient_privilege then ok := true; end;
  assert ok, 'users cannot spend credits';
  ok := false; begin perform grant_credits(auth.uid(), 100, 'free money'); exception when insufficient_privilege then ok := true; end;
  assert ok, 'users cannot mint credits';
  ok := false; begin insert into generated_clips (user_id,project_id,start_seconds,end_seconds) values (auth.uid(),'11111111-0000-0000-0000-000000000001',1,2); exception when insufficient_privilege then ok := true; end;
  assert ok, 'users cannot insert clips';
  ok := false; begin update credit_balances set balance = 99999; exception when insufficient_privilege then ok := true; end;
  assert ok, 'users cannot edit balance';
end $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
do $$ declare n int; ok boolean; begin
  assert (select count(*) from generated_clips) = 1, 'A sees own clip';
  update generated_clips set title = 'renamed';
  get diagnostics n = row_count; assert n = 1, 'A can rename own clip';
  ok := false; begin update generated_clips set storage_path = 'someone-elses/file.mp4'; exception when insufficient_privilege then ok := true; end;
  assert ok, 'A cannot repoint storage_path';
  ok := false; begin update generated_clips set start_seconds = 0; exception when insufficient_privilege then ok := true; end;
  assert ok, 'A cannot edit trim directly (must go through server validation)';
end $$;
rollback;
\echo ALL SQL TESTS PASSED
