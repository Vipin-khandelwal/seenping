-- ============================================================================
-- SeenPing — Phase 5 & Security Hardening Migration
-- Adds AI nudge caching columns and removes legacy client-side UPDATE policies
-- so all tracker updates flow exclusively through server-side API routes.
-- ============================================================================

alter table public.trackers
  add column if not exists ai_email_nudge text,
  add column if not exists ai_linkedin_nudge text,
  add column if not exists ai_generated_for_event_count integer not null default 0;

-- Lock down direct anon/authenticated access (server routes use service_role)
drop policy if exists "Public can insert trackers" on public.trackers;
drop policy if exists "Public can read trackers" on public.trackers;
drop policy if exists "Owners can read own trackers" on public.trackers;
drop policy if exists "Owners can update own trackers" on public.trackers;
drop policy if exists "Owners can delete own trackers" on public.trackers;
drop policy if exists "Public can read events" on public.events;
drop policy if exists "Owners can read own tracker events" on public.events;

revoke all on public.trackers from anon, authenticated;
revoke all on public.events from anon, authenticated;
revoke update, delete on public.feedback from anon, authenticated;
