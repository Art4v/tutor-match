-- ============================================================================
-- 0096_notification_emails — a user can turn notification emails off.
-- ----------------------------------------------------------------------------
-- Two switches on /account, both ON by default, so nothing changes for anyone
-- until they choose:
--
--   email_notifications  — emails about the user's own account: messages,
--                          lesson requests, reviews, verification and other
--                          admin decisions, the unread-message reminder.
--   email_announcements  — emails about new features.
--
-- The in-app notification is written either way; only the email is skipped.
-- The one reader is notifyUser() (lib/notifications.js), which every user
-- notification email already goes through.
--
-- NOT covered, on purpose: sign-up confirmation and password reset (sent by
-- Supabase, and needed to use the account), admin alerts (their own switch,
-- profiles.admin_alerts_muted, 0074) and Resend Broadcasts (their own
-- unsubscribe link).
--
-- Self-writable through "profile self update" (0001), like admin_alerts_muted:
-- profiles_guard_capabilities pins only the capability columns, and these are
-- a preference about the caller's own inbox.
--
-- Single additive file, safe with the previous app (which ignores the columns
-- and keeps emailing everyone). Deploy order: 0096 -> app.
-- ============================================================================

alter table public.profiles
  add column if not exists email_notifications boolean not null default true,
  add column if not exists email_announcements boolean not null default true;

comment on column public.profiles.email_notifications is
  'Email the user about their own account activity (0096). Off = in-app only.';
comment on column public.profiles.email_announcements is
  'Email the user about new features (0096). Off = in-app only.';
