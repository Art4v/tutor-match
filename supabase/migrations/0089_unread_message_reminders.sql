-- ============================================================================
-- tutormatch — 0089: remind tutors about week-old unread messages (single additive file)
-- ----------------------------------------------------------------------------
-- HOW TO APPLY:
--   Supabase Studio -> SQL Editor -> paste the contents of this file -> Run.
--
-- DEPENDS ON: 0001..0088 (in order). Uses 0044 (conversations, messages, read
--   cursors), 0045 (messages.unsent_at), 0049 (blocked_users), 0052
--   (profiles.status) and 0065 (tutor_profiles.partner_id).
--
-- DEPLOY ORDER: 0089 -> app (then set CRON_SECRET in Vercel). Additive: nothing
--   the previous app calls changes.
--
-- WHAT IT DOES
--   A tutor hears about a student's message once, at send time (0047). If that
--   email is missed the student waits indefinitely. The daily Vercel Cron job
--   /api/cron/unread-reminders calls claim_unread_message_reminders(), which
--   finds every conversation whose OLDEST student message unread by the tutor
--   is at least 7 days old, stamps it, and returns it so the route can send one
--   reminder per tutor (notifyUser: in-app row + email).
--
--   One reminder per unread streak, the 0047 re-arm rule: a conversation is
--   claimable while tutor_last_reminded_at is NULL or not after the tutor's
--   read cursor. Reading the thread re-arms it; a new message must then sit
--   unread for 7 days before the next reminder.
--
--   Claiming IS the dedupe: the UPDATE ... RETURNING stamps the rows it hands
--   back, and FOR UPDATE SKIP LOCKED keeps two overlapping runs from both
--   claiming one row. A failed email is therefore not retried (a nudge, by
--   decision).
--
--   Skipped: a disabled tutor or student (messaging is frozen for them), a
--   company tutor (shadow account, cannot sign in), and any pair with a block
--   in either direction.
--
--   Service role only: the cron route is the one caller.
-- ============================================================================

begin;

-- 1. The tutor's reminder cursor -----------------------------------------------------
alter table public.conversations
  add column if not exists tutor_last_reminded_at timestamptz;

-- 2. claim_unread_message_reminders() -------------------------------------------------
create or replace function public.claim_unread_message_reminders(p_limit int default 500)
returns table (
  conversation_id  uuid,
  tutor_id         uuid,
  student_id       uuid,
  oldest_unread_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with stale as (
    select c.id, u.oldest
      from public.conversations c
      cross join lateral (
        select min(m.created_at) as oldest
          from public.messages m
         where m.conversation_id = c.id
           and m.sender_id = c.student_id
           and m.unsent_at is null
           and m.created_at > coalesce(c.tutor_last_read_at, '-infinity'::timestamptz)
      ) u
      join public.profiles tp on tp.id = c.tutor_id
      join public.profiles sp on sp.id = c.student_id
      join public.tutor_profiles t on t.id = c.tutor_id
     where u.oldest is not null
       and u.oldest <= now() - interval '7 days'
       and (c.tutor_last_reminded_at is null
            or c.tutor_last_reminded_at <= coalesce(c.tutor_last_read_at, '-infinity'::timestamptz))
       and tp.status = 'enabled'
       and sp.status = 'enabled'
       and t.partner_id is null
       and not exists (
         select 1 from public.blocked_users b
          where (b.blocker_id = c.tutor_id   and b.blocked_id = c.student_id)
             or (b.blocker_id = c.student_id and b.blocked_id = c.tutor_id)
       )
     order by u.oldest
     limit greatest(coalesce(p_limit, 500), 1)
     for update of c skip locked
  )
  update public.conversations c
     set tutor_last_reminded_at = now()
    from stale
   where c.id = stale.id
  returning c.id, c.tutor_id, c.student_id, stale.oldest;
end;
$$;

revoke all     on function public.claim_unread_message_reminders(int) from public, anon, authenticated;
grant  execute on function public.claim_unread_message_reminders(int) to service_role;

commit;
