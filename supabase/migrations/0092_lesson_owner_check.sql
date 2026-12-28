-- 0092: lets a signed-in tutor's own browser ask "is this lesson page mine?"
-- (single additive file).
--
-- /lesson/<token> shows a banner to the tutor who owns the booking, like the
-- one on their own /book/<token> page. getMySchedule cannot answer it, because
-- it only returns lesson tokens for upcoming lessons in a range and for
-- accepted weekly bookings, so a past, cancelled or one-off booking would never
-- match.
--
-- The answer is about the caller only: true when the booking's tutor is
-- auth.uid(), false otherwise (wrong token, someone else's booking, signed
-- out). It reveals nothing a caller could not already see in /schedule.
--
-- Safe with the previous app. Deploy order: 0092 -> app.

begin;

create or replace function public.is_my_lesson_token(p_lesson_token text)
returns boolean language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1 from public.bookings b
     where b.lesson_token = p_lesson_token and b.tutor_id = auth.uid()
  )
$$;

revoke all on function public.is_my_lesson_token(text) from public, anon;
grant execute on function public.is_my_lesson_token(text) to authenticated;

commit;
