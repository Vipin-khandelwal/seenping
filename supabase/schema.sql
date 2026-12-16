-- ============================================================================
-- SeenPing — Hardened Supabase PostgreSQL Schema, Locked-Down RLS & Rate Limits
-- 100% Free & Open-Source Recruiter Read-Receipt & Link Tracker DB
-- Run this entire script inside the Supabase SQL Editor.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. trackers table
-- High-entropy IDs (>= 16 chars) + strict field length & URL protocol checks
-- ----------------------------------------------------------------------------
create table if not exists public.trackers (
  id text primary key,
  owner_token text not null,
  company_name text not null,
  destination_url text not null,
  user_email text not null,
  telegram_chat_id text,
  ntfy_topic text,
  ai_email_nudge text,
  ai_linkedin_nudge text,
  ai_generated_for_event_count integer not null default 0,
  alert_sent boolean not null default false,
  created_at timestamptz not null default now(),
  constraint chk_trackers_id_entropy check (char_length(id) >= 16 and char_length(id) <= 64),
  constraint chk_trackers_company_len check (char_length(company_name) between 1 and 80),
  constraint chk_trackers_url_len check (char_length(destination_url) between 10 and 500),
  constraint chk_trackers_url_http check (destination_url ~* '^https?://'),
  constraint chk_trackers_email_len check (char_length(user_email) between 3 and 120)
);

-- Upgrade existing installations cleanly (WITHOUT breaking legacy short demo rows)
alter table public.trackers
  add column if not exists owner_token text not null default '',
  add column if not exists telegram_chat_id text,
  add column if not exists ntfy_topic text,
  add column if not exists ai_email_nudge text,
  add column if not exists ai_linkedin_nudge text,
  add column if not exists ai_generated_for_event_count integer not null default 0;

-- ----------------------------------------------------------------------------
-- 2. events table
-- Stores live recruiter email opens ('email_open') & link clicks ('link_click')
-- ----------------------------------------------------------------------------
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  tracker_id text not null references public.trackers(id) on delete cascade,
  event_type text not null check (event_type in ('email_open', 'link_click')),
  city text not null default 'Unknown',
  device_os text not null default 'Unknown',
  user_agent text,
  opened_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 3. feedback table
-- Public community board: SELECT & INSERT allowed, UPDATE & DELETE strictly blocked
-- ----------------------------------------------------------------------------
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  category text not null check (
    category in (
      'Feature Request',
      'Bug Report',
      'UI Improvement',
      'Integration',
      'Integration (WhatsApp/Telegram)'
    )
  ),
  message text not null check (char_length(message) between 3 and 2000),
  author text not null default 'Anonymous' check (char_length(author) <= 80),
  status text not null default 'Planned',
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 4. Performance Indexes
-- ----------------------------------------------------------------------------
create index if not exists idx_trackers_owner_token_created
  on public.trackers (owner_token, created_at desc);

create index if not exists idx_events_tracker_id
  on public.events (tracker_id);

create index if not exists idx_events_opened_at
  on public.events (opened_at desc);

create index if not exists idx_feedback_created_at
  on public.feedback (created_at desc);

-- ----------------------------------------------------------------------------
-- 5. Daily Rate-Limit & Safe Single-ID Lookup RPCs (SECURITY DEFINER)
-- ----------------------------------------------------------------------------
create or replace function public.count_today_trackers(p_owner_token text)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
  from public.trackers
  where owner_token = p_owner_token
    and created_at >= ((now() at time zone 'Asia/Kolkata')::date::timestamp at time zone 'Asia/Kolkata');
$$;

-- Strict single-tracker lookup that NEVER allows table enumeration and NEVER exposes
-- raw user_email, telegram_chat_id, or owner_token.
create or replace function public.get_tracker_by_exact_id(p_tracker_id text)
returns table (
  id text,
  company_name text,
  destination_url text,
  masked_email text,
  ai_email_nudge text,
  ai_linkedin_nudge text,
  ai_generated_for_event_count integer,
  alert_sent boolean,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    t.id,
    t.company_name,
    t.destination_url,
    regexp_replace(t.user_email, '^([^@]{1,2})[^@]*(@.*)$', '\1***\2') as masked_email,
    t.ai_email_nudge,
    t.ai_linkedin_nudge,
    t.ai_generated_for_event_count,
    t.alert_sent,
    t.created_at
  from public.trackers t
  where char_length(p_tracker_id) >= 16
    and t.id = p_tracker_id
  limit 1;
$$;

-- ----------------------------------------------------------------------------
-- 6. Row Level Security (RLS) Lockdown
-- ZERO public/anon listing or direct table mutations on trackers & events!
-- All tracker/event reads & writes go through server-side Next.js API routes
-- authenticated with SUPABASE_SERVICE_ROLE_KEY.
-- ----------------------------------------------------------------------------
alter table public.trackers enable row level security;
alter table public.events enable row level security;
alter table public.feedback enable row level security;

-- Drop any legacy permissive policies on trackers & events
drop policy if exists "Public can insert trackers" on public.trackers;
drop policy if exists "Public can read trackers" on public.trackers;
drop policy if exists "Owners can read own trackers" on public.trackers;
drop policy if exists "Owners can update own trackers" on public.trackers;
drop policy if exists "Owners can delete own trackers" on public.trackers;
drop policy if exists "Public can read events" on public.events;
drop policy if exists "Owners can read own tracker events" on public.events;

-- Explicitly revoke direct anon/authenticated table access on trackers & events
-- so supabase.from('trackers').select('*') using NEXT_PUBLIC_SUPABASE_ANON_KEY is impossible.
revoke all on public.trackers from anon, authenticated;
revoke all on public.events from anon, authenticated;

-- feedback: allow SELECT and INSERT for anon/authenticated, strictly BLOCK UPDATE & DELETE
revoke update, delete on public.feedback from anon, authenticated;
grant select, insert on public.feedback to anon, authenticated;

drop policy if exists "Public can read feedback" on public.feedback;
create policy "Public can read feedback"
  on public.feedback
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Public can insert feedback" on public.feedback;
create policy "Public can insert feedback"
  on public.feedback
  for insert
  to anon, authenticated
  with check (
    char_length(message) between 3 and 2000
    and char_length(author) <= 80
  );

drop policy if exists "Public can update feedback" on public.feedback;
drop policy if exists "Public can delete feedback" on public.feedback;
