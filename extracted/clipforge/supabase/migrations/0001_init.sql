-- ClipForge initial schema. Run in the Supabase SQL editor or via `supabase db push`.
create extension if not exists "pgcrypto";

-- ---------- Enums ----------
create type plan_tier as enum ('free', 'starter', 'pro', 'business');
create type project_status as enum ('draft', 'processing', 'completed', 'failed');
create type project_kind as enum (
  'auto_clipper', 'text_story', 'reddit_story', 'instagram_story',
  'split_screen', 'quiz', 'timeline', 'voiceover', 'image'
);
create type job_status as enum ('queued', 'running', 'succeeded', 'failed', 'cancelled');
create type admin_role as enum ('admin', 'support');

-- ---------- Profiles ----------
create table profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table admin_roles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role admin_role not null default 'admin',
  created_at timestamptz not null default now()
);

create or replace function is_admin() returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from admin_roles where user_id = auth.uid());
$$;

-- ---------- Plans, subscriptions, credits ----------
create table plans (
  tier plan_tier primary key,
  name text not null,
  monthly_price_cents int not null default 0,
  annual_price_cents int not null default 0,
  monthly_credits int not null default 0,
  max_exports_per_month int,
  features jsonb not null default '[]',
  stripe_monthly_price_id text,
  stripe_annual_price_id text
);

insert into plans (tier, name, monthly_price_cents, annual_price_cents, monthly_credits, max_exports_per_month, features) values
  ('free', 'Free', 0, 0, 30, 5, '["30 AI credits / month","5 exports / month","Basic templates"]'),
  ('starter', 'Starter', 1900, 18200, 300, 40, '["300 AI credits / month","40 exports / month","Standard exports (1080p)","All templates"]'),
  ('pro', 'Pro', 4900, 47000, 1200, 200, '["1,200 AI credits / month","200 exports / month","Advanced timeline tools","Premium voices","High-quality exports"]'),
  ('business', 'Business', 12900, 123800, 5000, null, '["5,000 AI credits / month","Unlimited exports","Team features","Priority processing","Advanced project management"]');

create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  tier plan_tier not null default 'free' references plans (tier),
  billing_interval text not null default 'monthly' check (billing_interval in ('monthly', 'annual')),
  status text not null default 'active',
  provider text,
  provider_customer_id text,
  provider_subscription_id text,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table credit_balances (
  user_id uuid primary key references auth.users (id) on delete cascade,
  balance int not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);

create table credit_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  amount int not null,
  reason text not null,
  ref_id uuid,
  created_at timestamptz not null default now()
);
create index on credit_transactions (user_id, created_at desc);

create table payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null,
  provider_payment_id text not null,
  amount_cents int not null,
  currency text not null default 'usd',
  status text not null,
  description text,
  created_at timestamptz not null default now(),
  unique (provider, provider_payment_id)
);

-- ---------- Projects and media ----------
create table projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null default 'Untitled project',
  kind project_kind not null,
  status project_status not null default 'draft',
  settings jsonb not null default '{}',
  thumbnail_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on projects (user_id, updated_at desc);

create table uploaded_videos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  project_id uuid references projects (id) on delete cascade,
  storage_path text not null,
  original_name text,
  size_bytes bigint,
  duration_seconds numeric,
  source_url text,
  created_at timestamptz not null default now()
);

create table generated_clips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  project_id uuid not null references projects (id) on delete cascade,
  source_video_id uuid references uploaded_videos (id) on delete set null,
  storage_path text,
  start_seconds numeric,
  end_seconds numeric,
  hook_score numeric,
  title text,
  transcript jsonb,
  created_at timestamptz not null default now()
);

create table voice_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null,
  provider_voice_id text not null,
  name text not null,
  is_favorite boolean not null default false,
  consent_confirmed boolean not null default false,
  created_at timestamptz not null default now()
);

create table templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind project_kind not null,
  min_tier plan_tier not null default 'free',
  settings jsonb not null default '{}',
  preview_path text,
  is_published boolean not null default false,
  created_at timestamptz not null default now()
);

create table processing_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  project_id uuid references projects (id) on delete cascade,
  type text not null,
  status job_status not null default 'queued',
  progress int not null default 0 check (progress between 0 and 100),
  payload jsonb not null default '{}',
  error text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index on processing_jobs (status, created_at);
create index on processing_jobs (user_id, created_at desc);

create table usage_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  event text not null,
  meta jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table support_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  email text not null,
  subject text not null,
  message text not null,
  status text not null default 'open',
  created_at timestamptz not null default now()
);

-- ---------- Triggers ----------
create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

create trigger trg_profiles_touch before update on profiles for each row execute function touch_updated_at();
create trigger trg_projects_touch before update on projects for each row execute function touch_updated_at();
create trigger trg_subs_touch before update on subscriptions for each row execute function touch_updated_at();

-- New user bootstrap: profile, free subscription, starting credits.
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare start_credits int;
begin
  insert into profiles (id, full_name, avatar_url)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'), new.raw_user_meta_data->>'avatar_url');
  insert into subscriptions (user_id, tier) values (new.id, 'free');
  select monthly_credits into start_credits from plans where tier = 'free';
  insert into credit_balances (user_id, balance) values (new.id, start_credits);
  insert into credit_transactions (user_id, amount, reason) values (new.id, start_credits, 'signup_grant');
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- Atomic credit spend. Called server-side; fails if balance is insufficient.
create or replace function spend_credits(p_user uuid, p_amount int, p_reason text, p_ref uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare new_balance int;
begin
  if p_amount <= 0 then raise exception 'amount must be positive'; end if;
  update credit_balances set balance = balance - p_amount, updated_at = now()
   where user_id = p_user and balance >= p_amount returning balance into new_balance;
  if new_balance is null then raise exception 'insufficient_credits'; end if;
  insert into credit_transactions (user_id, amount, reason, ref_id) values (p_user, -p_amount, p_reason, p_ref);
  return new_balance;
end $$;
revoke all on function spend_credits from public, anon, authenticated;

-- ---------- Row-level security ----------
alter table profiles enable row level security;
alter table admin_roles enable row level security;
alter table plans enable row level security;
alter table subscriptions enable row level security;
alter table credit_balances enable row level security;
alter table credit_transactions enable row level security;
alter table payments enable row level security;
alter table projects enable row level security;
alter table uploaded_videos enable row level security;
alter table generated_clips enable row level security;
alter table voice_profiles enable row level security;
alter table templates enable row level security;
alter table processing_jobs enable row level security;
alter table usage_events enable row level security;
alter table support_requests enable row level security;

create policy "plans readable" on plans for select using (true);
create policy "templates published" on templates for select using (is_published or is_admin());
create policy "templates admin write" on templates for all using (is_admin()) with check (is_admin());

create policy "profile own read" on profiles for select using (id = auth.uid() or is_admin());
create policy "profile own update" on profiles for update using (id = auth.uid()) with check (id = auth.uid());

create policy "admin roles self read" on admin_roles for select using (user_id = auth.uid());

-- Money and credits are written only by server code using the service role.
create policy "sub own read" on subscriptions for select using (user_id = auth.uid() or is_admin());
create policy "credits own read" on credit_balances for select using (user_id = auth.uid() or is_admin());
create policy "credit tx own read" on credit_transactions for select using (user_id = auth.uid() or is_admin());
create policy "payments own read" on payments for select using (user_id = auth.uid() or is_admin());

create policy "projects own all" on projects for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "projects admin read" on projects for select using (is_admin());
create policy "videos own all" on uploaded_videos for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "clips own all" on generated_clips for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "voices own all" on voice_profiles for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "jobs own read" on processing_jobs for select using (user_id = auth.uid() or is_admin());
create policy "usage own read" on usage_events for select using (user_id = auth.uid() or is_admin());

create policy "support insert" on support_requests for insert with check (user_id is null or user_id = auth.uid());
create policy "support own read" on support_requests for select using (user_id = auth.uid() or is_admin());
create policy "support admin update" on support_requests for update using (is_admin());

-- ---------- Storage ----------
insert into storage.buckets (id, name, public) values ('videos', 'videos', false) on conflict do nothing;
create policy "videos own objects" on storage.objects for all
  using (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text);
