-- 0093: a private calendar link for a tutor's whole schedule (single additive
-- file).
--
-- /calendar/<token>/lessons.ics is one file of a tutor's accepted lessons. A
-- calendar app subscribes to it and fetches it again by itself, so new and
-- cancelled lessons carry over; the same URL is also the one-time download.
--
-- The token is separate from link_token because the two reveal different
-- things: the booking link goes to every student and never shows a name, while
-- this one lists every student's name and belongs to the tutor alone. Every
-- tutor has one from the start (the default is volatile, so each existing row
-- gets its own value) and get_my_schedule already returns it with the settings.
--
-- Safe with the previous app. Deploy order: 0093 -> app.

begin;

alter table public.booking_settings
  add column if not exists calendar_token text not null unique default public._booking_token()
    check (calendar_token ~ '^[0-9a-f]{32}$');

create or replace function public.reset_calendar_link()
returns text language plpgsql security definer set search_path = public
as $$
declare
  v_id    uuid := public._require_booking_tutor();
  v_token text := public._booking_token();
begin
  update public.booking_settings set calendar_token = v_token, updated_at = now() where tutor_id = v_id;
  if not found then raise exception 'booking is not set up' using errcode = 'P0002'; end if;
  return v_token;
end;
$$;

-- Accepted lessons only: every upcoming one, plus the last 90 days so a lesson
-- does not vanish from a subscribed calendar the moment it ends. NULL for a
-- wrong token, a reset one or a disabled tutor. jsonb, so PostgREST's 1000-row
-- cap never truncates it.
create or replace function public.get_calendar_feed(p_token text)
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'lessons', (select coalesce(jsonb_agg(jsonb_build_object(
                         'id', l.id, 'name', coalesce(st.name, b.requested_name),
                         'starts_at', l.starts_at, 'ends_at', l.ends_at) order by l.starts_at), '[]')
                  from public.booking_lessons l
                  join public.bookings b on b.id = l.booking_id
                  left join public.booking_students st on st.id = b.student_id
                 where l.tutor_id = s.tutor_id and l.status = 'scheduled'
                   and l.ends_at > now() - interval '90 days'))
    from public.booking_settings s
    join public.tutor_profiles t on t.id = s.tutor_id
    join public.profiles p on p.id = s.tutor_id
   where s.calendar_token = p_token and p.status = 'enabled' and t.partner_id is null
$$;

revoke all on function public.reset_calendar_link() from public, anon, authenticated;
grant execute on function public.reset_calendar_link() to authenticated;
revoke all on function public.get_calendar_feed(text) from public, anon, authenticated;
grant execute on function public.get_calendar_feed(text) to service_role;

commit;
