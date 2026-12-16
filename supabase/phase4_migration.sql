-- ============================================================================
-- SeenPing — Phase 4 Migration (Optional Telegram Instant Mobile Alerts)
-- Run this in your Supabase SQL Editor if upgrading from Phase 2/3.
-- ============================================================================

alter table public.trackers
  add column if not exists telegram_chat_id text;
