-- ============================================================================
-- tutormatch — 0090: tutor bookings (single additive file)
-- ----------------------------------------------------------------------------
-- HOW TO APPLY:
--   Supabase Studio -> SQL Editor -> paste the contents of this file -> Run.
--
-- DEPENDS ON: 0001..0089 (in order). Uses 0052 (profiles.status), 0065
--   (tutor_profiles.partner_id) and 0070 (_require_own_tutor).
--
-- DEPLOY ORDER: 0090 -> app. Additive: nothing the previous app calls changes.
--
-- THE MODEL
--   A tutor sets their normal week and shares a private link. A student opens
--   it, drags across free time, types a NAME (no account, no email) and sends a
--   request, one-off or weekly. The tutor accepts or declines.
--
--   booking_settings    one row per tutor using the tool (hours, zone, link)
--   booking_days_off    whole dates the tutor is away
--   booking_students    the tutor's own list of students (a name, nothing else)
--   bookings            one row per request or tutor-added lesson, weekly or not
--   booking_lessons     the actual dated lessons, one row each
--   booking_homework    the tutor's private homework notes
--   booking_attempts    hashed-IP counter behind the request limit
--
-- WORTH NOT REDISCOVERING
--   * NO CLIENT POLICIES on any table: every read and write is one of the
--     functions below. Tutor functions act on auth.uid(); the student ones are
--     service role only, called by routes that hold the link or lesson token.
--   * Double booking is refused by an EXCLUSION CONSTRAINT, not by a check in a
--     route, so two students submitting together cannot both win.
--   * Lessons are real rows created 52 weeks ahead (_booking_horizon) and
--     extended by the daily job. generated_until is the last date CONSIDERED, so
--     a week that was skipped or cancelled is never created again.
--   * A weekly booking stores local date + time + zone; each lesson's instant is
--     computed from them, so 4 pm stays 4 pm through daylight saving.
--   * A pending request holds its time until it is answered (by decision). A
--     one-off whose time has passed can no longer be accepted ('lapsed').
--   * Owed = a scheduled lesson that has ended and is not marked paid. No money
--     moves through the site.
--   * A student is known by a typed name only, so the tutor picks which student
--     a request belongs to when accepting it. Two Sams are two rows.
-- ============================================================================

begin;

create extension if not exists btree_gist with schema extensions;
set local search_path = public, extensions;

-- ── 1. Tables ───────────────────────────────────────────────────────────────
create table if not exists public.booking_settings (
  tutor_id            uuid primary key references public.tutor_profiles(id) on delete cascade,
  link_token          text not null unique check (link_token ~ '^[0-9a-f]{32}$'),
  timezone            text not null check (timezone in (
                        'Australia/Sydney', 'Australia/Melbourne', 'Australia/Hobart', 'Australia/Brisbane',
                        'Australia/Adelaide', 'Australia/Darwin', 'Australia/Perth')),
  -- [{ d: 0..6 (Mon = 0), s: start minute, e: end minute }], 30-minute steps.
  weekly_hours        jsonb not null default '[]'::jsonb,
  cancel_notice_hours int  not null default 24 check (cancel_notice_hours between 0 and 336),
  accepting           boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create table if not exists public.booking_days_off (
  tutor_id uuid not null references public.tutor_profiles(id) on delete cascade,
  day      date not null,
  primary key (tutor_id, day)
);

create table if not exists public.booking_students (
  id         uuid primary key default gen_random_uuid(),
  tutor_id   uuid not null references public.tutor_profiles(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now()
);
create index if not exists booking_students_tutor on public.booking_students (tutor_id);

create table if not exists public.bookings (
  id              uuid primary key default gen_random_uuid(),
  tutor_id        uuid not null references public.tutor_profiles(id) on delete cascade,
  student_id      uuid references public.booking_students(id) on delete cascade,
  requested_name  text not null check (char_length(btrim(requested_name)) between 1 and 60),
  status          text not null check (status in ('pending', 'accepted', 'declined', 'withdrawn', 'cancelled', 'lapsed')),
  source          text not null check (source in ('student', 'tutor')),
  weekly          boolean not null default false,
  start_date      date not null,
  start_time      time not null,
  duration_min    int  not null check (duration_min between 30 and 1440 and duration_min % 30 = 0),
  timezone        text not null,
  amount_cents    int  check (amount_cents between 0 and 1000000),
  lesson_token    text not null unique check (lesson_token ~ '^[0-9a-f]{32}$'),
  generated_until date not null,
  created_at      timestamptz not null default now(),
  closed_at       timestamptz,
  constraint bookings_accepted_has_student check (status not in ('accepted', 'cancelled') or student_id is not null)
);
create index if not exists bookings_tutor_status on public.bookings (tutor_id, status);
create index if not exists bookings_student on public.bookings (student_id);

create table if not exists public.booking_lessons (
  id           uuid primary key default gen_random_uuid(),
  booking_id   uuid not null references public.bookings(id) on delete cascade,
  tutor_id     uuid not null references public.tutor_profiles(id) on delete cascade,
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  status       text not null check (status in ('held', 'scheduled', 'cancelled')),
  amount_cents int check (amount_cents between 0 and 1000000),
  paid_at      timestamptz,
  cancelled_by text check (cancelled_by in ('student', 'tutor')),
  check (ends_at > starts_at),
  -- The double-booking rule. Touching lessons (one ends as the next starts) are fine.
  constraint booking_lessons_no_overlap exclude using gist (
    tutor_id with =, tstzrange(starts_at, ends_at) with &&
  ) where (status in ('held', 'scheduled'))
);
create index if not exists booking_lessons_booking on public.booking_lessons (booking_id, starts_at);
create index if not exists booking_lessons_tutor_time on public.booking_lessons (tutor_id, starts_at);

create table if not exists public.booking_homework (
  id         uuid primary key default gen_random_uuid(),
  tutor_id   uuid not null references public.tutor_profiles(id) on delete cascade,
  student_id uuid not null references public.booking_students(id) on delete cascade,
  note       text not null check (char_length(btrim(note)) between 1 and 500),
  due_on     date not null,
  done_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists booking_homework_tutor on public.booking_homework (tutor_id, due_on);
create index if not exists booking_homework_student on public.booking_homework (student_id);

create table if not exists public.booking_attempts (
  ip_hash      text        not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  attempted_at timestamptz not null default now()
);
create index if not exists booking_attempts_ip_time on public.booking_attempts (ip_hash, attempted_at);

do $$
declare t text;
begin
  foreach t in array array['booking_settings', 'booking_days_off', 'booking_students', 'bookings',
                           'booking_lessons', 'booking_homework', 'booking_attempts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
  end loop;
end $$;

-- ── 2. Internal helpers ─────────────────────────────────────────────────────
create or replace function public._booking_token()
returns text language sql volatile set search_path = public
as $$ select replace(gen_random_uuid()::text, '-', '') $$;

-- How far ahead lessons exist and can be requested.
create or replace function public._booking_horizon(p_timezone text)
returns date language sql stable set search_path = public
as $$ select (now() at time zone p_timezone)::date + 364 $$;

-- One writer at a time per tutor, so "check then insert" is safe. The exclusion
-- constraint is still the guarantee; this keeps losers on the friendly path.
create or replace function public._lock_bookings(p_tutor_id uuid)
returns void language sql volatile set search_path = public
as $$ select pg_advisory_xact_lock(hashtextextended('bookings:' || p_tutor_id::text, 0)) $$;

-- The signed-in tutor: own profile, not a company tutor, account enabled.
create or replace function public._require_booking_tutor()
returns uuid language plpgsql set search_path = public
as $$
declare
  v_id uuid := public._require_own_tutor();
begin
  if not exists (select 1 from public.profiles where id = v_id and status = 'enabled') then
    raise exception 'This account is disabled.' using errcode = '42501', hint = 'disabled';
  end if;
  perform public._lock_bookings(v_id);
  return v_id;
end;
$$;

create or replace function public._clean_booking_name(p_name text)
returns text language plpgsql immutable set search_path = public
as $$
declare
  v text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
begin
  if char_length(v) not between 1 and 60 then
    raise exception 'Enter a name of up to 60 characters.' using errcode = '22023', hint = 'bad_name';
  end if;
  return v;
end;
$$;

-- Create a booking's lessons from p_from up to p_until (weekly), or the single
-- one. Weeks that hit a day off or another lesson are skipped and returned.
create or replace function public._create_booking_lessons(
  p_booking_id uuid, p_from date, p_until date, p_honour_days_off boolean
)
returns jsonb language plpgsql set search_path = public
as $$
declare
  b         public.bookings%rowtype;
  v_day     date := p_from;
  v_start   timestamptz;
  v_end     timestamptz;
  v_skipped jsonb := '[]'::jsonb;
begin
  select * into b from public.bookings where id = p_booking_id;
  while v_day <= p_until loop
    v_start := (v_day + b.start_time) at time zone b.timezone;
    v_end   := v_start + make_interval(mins => b.duration_min);
    if (p_honour_days_off and exists (
          select 1 from public.booking_days_off d where d.tutor_id = b.tutor_id and d.day = v_day))
       or exists (
          select 1 from public.booking_lessons l
           where l.tutor_id = b.tutor_id and l.status in ('held', 'scheduled')
             and tstzrange(l.starts_at, l.ends_at) && tstzrange(v_start, v_end)) then
      v_skipped := v_skipped || to_jsonb(v_day);
    else
      insert into public.booking_lessons (booking_id, tutor_id, starts_at, ends_at, status, amount_cents)
      values (b.id, b.tutor_id, v_start, v_end,
              case when b.status = 'pending' then 'held' else 'scheduled' end, b.amount_cents);
    end if;
    exit when not b.weekly;
    v_day := v_day + 7;
  end loop;
  return v_skipped;
end;
$$;

-- Upcoming weeks a weekly booking has no lesson in (a day off or a clash).
create or replace function public._booking_skipped(p_booking_id uuid)
returns jsonb language sql stable set search_path = public
as $$
  select coalesce(jsonb_agg(g::date order by g), '[]')
    from public.bookings b
    cross join lateral generate_series(b.start_date::timestamp, b.generated_until::timestamp, interval '7 days') g
   where b.id = p_booking_id and b.weekly and g::date >= (now() at time zone b.timezone)::date
     and not exists (select 1 from public.booking_lessons l
                      where l.booking_id = b.id and (l.starts_at at time zone b.timezone)::date = g::date)
$$;

-- ── 3. Tutor: settings ──────────────────────────────────────────────────────
create or replace function public.save_booking_settings(
  p_timezone text, p_weekly_hours jsonb, p_cancel_notice_hours int, p_accepting boolean
)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid := public._require_booking_tutor();
  r    jsonb;
  s    int;
  e    int;
begin
  if jsonb_typeof(p_weekly_hours) is distinct from 'array' or jsonb_array_length(p_weekly_hours) > 168 then
    raise exception 'bad weekly hours' using errcode = '22023';
  end if;
  for r in select * from jsonb_array_elements(p_weekly_hours) loop
    if coalesce(r->>'d', '') !~ '^[0-6]$' or coalesce(r->>'s', '') !~ '^\d{1,4}$' or coalesce(r->>'e', '') !~ '^\d{1,4}$' then
      raise exception 'bad weekly hours' using errcode = '22023';
    end if;
    s := (r->>'s')::int;
    e := (r->>'e')::int;
    if s % 30 <> 0 or e % 30 <> 0 or s >= e or e > 1440 then
      raise exception 'bad weekly hours' using errcode = '22023';
    end if;
  end loop;

  insert into public.booking_settings as bs
    (tutor_id, link_token, timezone, weekly_hours, cancel_notice_hours, accepting)
  values
    (v_id, public._booking_token(), p_timezone, p_weekly_hours, p_cancel_notice_hours, p_accepting)
  on conflict (tutor_id) do update
     set timezone = excluded.timezone, weekly_hours = excluded.weekly_hours,
         cancel_notice_hours = excluded.cancel_notice_hours, accepting = excluded.accepting,
         updated_at = now();
end;
$$;

create or replace function public.reset_booking_link()
returns text language plpgsql security definer set search_path = public
as $$
declare
  v_id    uuid := public._require_booking_tutor();
  v_token text := public._booking_token();
begin
  update public.booking_settings set link_token = v_token, updated_at = now() where tutor_id = v_id;
  if not found then raise exception 'booking is not set up' using errcode = 'P0002'; end if;
  return v_token;
end;
$$;

-- Mark (or clear) a run of whole days off. Lessons already booked on those days
-- stay booked; the count comes back so the page can say so.
create or replace function public.set_booking_days_off(p_from date, p_to date, p_off boolean)
returns int language plpgsql security definer set search_path = public
as $$
declare
  v_id    uuid := public._require_booking_tutor();
  v_zone  text;
  v_count int;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose up to a year of dates, with the first date before the last.' using errcode = '22023';
  end if;
  select timezone into v_zone from public.booking_settings where tutor_id = v_id;
  if not found then raise exception 'booking is not set up' using errcode = 'P0002'; end if;

  if p_off then
    insert into public.booking_days_off (tutor_id, day)
    select v_id, g::date from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g
    on conflict do nothing;
  else
    delete from public.booking_days_off where tutor_id = v_id and day between p_from and p_to;
  end if;

  select count(*) into v_count from public.booking_lessons
   where tutor_id = v_id and status = 'scheduled' and starts_at > now()
     and (starts_at at time zone v_zone)::date between p_from and p_to;
  return v_count;
end;
$$;

-- ── 4. Tutor: requests and lessons ──────────────────────────────────────────
create or replace function public._booking_student(p_tutor_id uuid, p_student_id uuid, p_name text)
returns uuid language plpgsql set search_path = public
as $$
declare v_id uuid;
begin
  if p_student_id is not null then
    select id into v_id from public.booking_students where id = p_student_id and tutor_id = p_tutor_id;
    if not found then raise exception 'no such student' using errcode = 'P0002'; end if;
    return v_id;
  end if;
  insert into public.booking_students (tutor_id, name)
  values (p_tutor_id, public._clean_booking_name(p_name)) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.accept_booking(
  p_booking_id uuid, p_student_id uuid, p_new_name text, p_amount_cents int
)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_id      uuid := public._require_booking_tutor();
  b         public.bookings%rowtype;
  v_student uuid;
begin
  select * into b from public.bookings where id = p_booking_id and tutor_id = v_id for update;
  if not found then raise exception 'no such request' using errcode = 'P0002'; end if;
  if b.status <> 'pending' then
    return jsonb_build_object('applied', false, 'status', b.status);
  end if;

  -- Time already gone while the request waited.
  delete from public.booking_lessons where booking_id = b.id and starts_at <= now();
  if not exists (select 1 from public.booking_lessons where booking_id = b.id) then
    update public.bookings set status = 'lapsed', closed_at = now() where id = b.id;
    return jsonb_build_object('applied', false, 'status', 'lapsed');
  end if;

  v_student := public._booking_student(v_id, p_student_id, coalesce(p_new_name, b.requested_name));
  update public.bookings set status = 'accepted', student_id = v_student, amount_cents = p_amount_cents where id = b.id;
  update public.booking_lessons set status = 'scheduled', amount_cents = p_amount_cents where booking_id = b.id;
  return jsonb_build_object('applied', true, 'status', 'accepted');
end;
$$;

-- One or many. Returns how many were still waiting.
create or replace function public.decline_bookings(p_booking_ids uuid[])
returns int language plpgsql security definer set search_path = public
as $$
declare
  v_id  uuid := public._require_booking_tutor();
  v_ids uuid[];
begin
  with d as (
    update public.bookings set status = 'declined', closed_at = now()
     where tutor_id = v_id and status = 'pending' and id = any(p_booking_ids)
    returning id
  )
  select coalesce(array_agg(id), '{}') into v_ids from d;
  delete from public.booking_lessons where booking_id = any(v_ids);
  return cardinality(v_ids);
end;
$$;

-- A lesson the tutor adds themselves. Their own hours and days off do not
-- restrict them for a one-off; a weekly one still skips days off. A one-off may
-- be in the past, so an unpaid lesson can be recorded.
create or replace function public.add_tutor_lesson(
  p_student_id uuid, p_name text, p_date date, p_time time, p_duration_min int, p_weekly boolean, p_amount_cents int
)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_id      uuid := public._require_booking_tutor();
  v_zone    text;
  v_today   date;
  v_until   date;
  v_booking uuid;
  v_student uuid;
  v_skipped jsonb;
begin
  select timezone into v_zone from public.booking_settings where tutor_id = v_id;
  if not found then raise exception 'booking is not set up' using errcode = 'P0002'; end if;
  v_today := (now() at time zone v_zone)::date;
  if p_date is null or p_time is null or p_date > public._booking_horizon(v_zone)
     or p_date < (case when p_weekly then v_today else v_today - 366 end) then
    raise exception 'Choose a date within a year of today.' using errcode = '22023', hint = 'bad_time';
  end if;
  v_until := case when p_weekly then public._booking_horizon(v_zone) else p_date end;
  v_student := public._booking_student(v_id, p_student_id, p_name);

  insert into public.bookings (tutor_id, student_id, requested_name, status, source, weekly, start_date, start_time,
                               duration_min, timezone, amount_cents, lesson_token, generated_until)
  select v_id, s.id, s.name, 'accepted', 'tutor', coalesce(p_weekly, false), p_date, p_time, p_duration_min, v_zone,
         p_amount_cents, public._booking_token(), v_until
    from public.booking_students s where s.id = v_student
  returning id into v_booking;

  v_skipped := public._create_booking_lessons(v_booking, p_date, v_until, coalesce(p_weekly, false));
  if v_skipped @> to_jsonb(p_date) then
    raise exception 'That time overlaps another lesson or a day off.' using errcode = '23P01', hint = 'slot_taken';
  end if;
  return jsonb_build_object('booking_id', v_booking, 'skipped', v_skipped);
end;
$$;

-- Cancel one lesson. Also covers a past lesson that did not happen, which then
-- stops counting as owed.
create or replace function public.cancel_booking_lesson(p_lesson_id uuid)
returns boolean language plpgsql security definer set search_path = public
as $$
declare
  v_id      uuid := public._require_booking_tutor();
  v_booking uuid;
begin
  update public.booking_lessons set status = 'cancelled', cancelled_by = 'tutor'
   where id = p_lesson_id and tutor_id = v_id and status = 'scheduled'
  returning booking_id into v_booking;
  if not found then return false; end if;
  update public.bookings set status = 'cancelled', closed_at = now()
   where id = v_booking and not weekly and status = 'accepted';
  return true;
end;
$$;

-- End a weekly booking: every future lesson goes, past ones stay on the record.
create or replace function public.end_booking(p_booking_id uuid)
returns int language plpgsql security definer set search_path = public
as $$
declare
  v_id    uuid := public._require_booking_tutor();
  v_count int;
begin
  update public.bookings set status = 'cancelled', closed_at = now()
   where id = p_booking_id and tutor_id = v_id and status = 'accepted';
  if not found then return 0; end if;
  update public.booking_lessons set status = 'cancelled', cancelled_by = 'tutor'
   where booking_id = p_booking_id and status = 'scheduled' and starts_at > now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ── 5. Tutor: payments, homework, students ──────────────────────────────────
create or replace function public.set_lesson_paid(p_lesson_id uuid, p_paid boolean)
returns void language plpgsql security definer set search_path = public
as $$
declare v_id uuid := public._require_booking_tutor();
begin
  update public.booking_lessons set paid_at = case when p_paid then coalesce(paid_at, now()) end
   where id = p_lesson_id and tutor_id = v_id and status = 'scheduled';
  if not found then raise exception 'no such lesson' using errcode = 'P0002'; end if;
end;
$$;

-- p_and_future also reprices the booking and its later unpaid lessons.
create or replace function public.set_lesson_amount(p_lesson_id uuid, p_amount_cents int, p_and_future boolean)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid := public._require_booking_tutor();
  l    public.booking_lessons%rowtype;
begin
  update public.booking_lessons set amount_cents = p_amount_cents
   where id = p_lesson_id and tutor_id = v_id and status = 'scheduled' returning * into l;
  if not found then raise exception 'no such lesson' using errcode = 'P0002'; end if;
  if p_and_future then
    update public.bookings set amount_cents = p_amount_cents where id = l.booking_id;
    update public.booking_lessons set amount_cents = p_amount_cents
     where booking_id = l.booking_id and status = 'scheduled' and paid_at is null and starts_at > l.starts_at;
  end if;
end;
$$;

create or replace function public.add_booking_homework(p_student_id uuid, p_note text, p_due_on date)
returns void language plpgsql security definer set search_path = public
as $$
declare v_id uuid := public._require_booking_tutor();
begin
  if not exists (select 1 from public.booking_students where id = p_student_id and tutor_id = v_id) then
    raise exception 'no such student' using errcode = 'P0002';
  end if;
  insert into public.booking_homework (tutor_id, student_id, note, due_on)
  values (v_id, p_student_id, btrim(p_note), p_due_on);
end;
$$;

create or replace function public.set_homework_done(p_homework_id uuid, p_done boolean)
returns void language plpgsql security definer set search_path = public
as $$
declare v_id uuid := public._require_booking_tutor();
begin
  update public.booking_homework set done_at = case when p_done then coalesce(done_at, now()) end
   where id = p_homework_id and tutor_id = v_id;
end;
$$;

create or replace function public.delete_booking_homework(p_homework_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v_id uuid := public._require_booking_tutor();
begin
  delete from public.booking_homework where id = p_homework_id and tutor_id = v_id;
end;
$$;

create or replace function public.rename_booking_student(p_student_id uuid, p_name text)
returns void language plpgsql security definer set search_path = public
as $$
declare v_id uuid := public._require_booking_tutor();
begin
  update public.booking_students set name = public._clean_booking_name(p_name)
   where id = p_student_id and tutor_id = v_id;
end;
$$;

-- Fix a wrong pick at accept time: the booking and all its lessons move over.
create or replace function public.move_booking_to_student(p_booking_id uuid, p_student_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v_id uuid := public._require_booking_tutor();
begin
  update public.bookings set student_id = public._booking_student(v_id, p_student_id, null)
   where id = p_booking_id and tutor_id = v_id and student_id is not null;
  if not found then raise exception 'no such lesson' using errcode = 'P0002'; end if;
end;
$$;

-- Deletes the student and, by cascade, every booking, lesson, payment and
-- homework record of theirs.
create or replace function public.delete_booking_student(p_student_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v_id uuid := public._require_booking_tutor();
begin
  delete from public.booking_students where id = p_student_id and tutor_id = v_id;
end;
$$;

-- ── 6. Tutor: the one read ──────────────────────────────────────────────────
-- Everything /schedule shows, with lessons limited to the visible window. jsonb,
-- so PostgREST's 1000-row cap never truncates it.
create or replace function public.get_my_schedule(p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare
  v_id   uuid := auth.uid();
  v_rate int;
begin
  select t.rate into v_rate from public.tutor_profiles t join public.profiles p on p.id = t.id
   where t.id = v_id and t.partner_id is null and p.status = 'enabled';
  if not found then raise exception 'no tutor profile for current user' using errcode = '42501'; end if;

  return jsonb_build_object(
    'rate', v_rate,
    'settings', (select to_jsonb(s) - 'tutor_id' from public.booking_settings s where s.tutor_id = v_id),
    'days_off', (select coalesce(jsonb_agg(d.day order by d.day), '[]') from public.booking_days_off d
                  where d.tutor_id = v_id and d.day >= current_date - 1),
    'students', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by lower(s.name), s.created_at), '[]')
                   from public.booking_students s where s.tutor_id = v_id),
    'requests', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', b.id, 'name', b.requested_name, 'weekly', b.weekly, 'duration_min', b.duration_min,
                    'token', b.lesson_token, 'starts_at', f.first_start, 'skipped', public._booking_skipped(b.id),
                    'created_at', b.created_at) order by b.created_at), '[]')
                   from public.bookings b
                   join lateral (select min(l.starts_at) first_start, count(*) n from public.booking_lessons l
                                  where l.booking_id = b.id and l.starts_at > now()) f on f.n > 0
                  where b.tutor_id = v_id and b.status = 'pending'),
    'lessons', (select coalesce(jsonb_agg(public._lesson_json(l, b) order by l.starts_at), '[]')
                  from public.booking_lessons l join public.bookings b on b.id = l.booking_id
                 where l.tutor_id = v_id and l.status in ('held', 'scheduled') and l.starts_at < p_to and l.ends_at > p_from),
    'owed', (select coalesce(jsonb_agg(public._lesson_json(l, b) order by l.starts_at), '[]')
               from public.booking_lessons l join public.bookings b on b.id = l.booking_id
              where l.tutor_id = v_id and l.status = 'scheduled' and l.ends_at <= now() and l.paid_at is null),
    'paid', (select coalesce(jsonb_agg(public._lesson_json(l, b) order by l.paid_at desc), '[]')
               from (select * from public.booking_lessons x where x.tutor_id = v_id and x.status = 'scheduled'
                        and x.paid_at is not null order by x.paid_at desc limit 200) l
               join public.bookings b on b.id = l.booking_id),
    'weekly', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', b.id, 'student_id', b.student_id, 'duration_min', b.duration_min, 'token', b.lesson_token,
                    'next_starts_at', (select min(l.starts_at) from public.booking_lessons l
                                        where l.booking_id = b.id and l.status = 'scheduled' and l.starts_at > now()))
                    order by b.created_at), '[]')
                 from public.bookings b where b.tutor_id = v_id and b.weekly and b.status = 'accepted'),
    'homework', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'student_id', h.student_id, 'note', h.note,
                    'due_on', h.due_on, 'done_at', h.done_at, 'created_at', h.created_at) order by h.due_on, h.created_at), '[]')
                   from public.booking_homework h
                  where h.tutor_id = v_id and (h.done_at is null or h.done_at > now() - interval '30 days'))
  );
end;
$$;

create or replace function public._lesson_json(l public.booking_lessons, b public.bookings)
returns jsonb language sql stable set search_path = public
as $$
  select jsonb_build_object(
    'id', l.id, 'booking_id', b.id, 'student_id', b.student_id, 'name', b.requested_name, 'status', l.status,
    'starts_at', l.starts_at, 'ends_at', l.ends_at, 'weekly', b.weekly, 'token', b.lesson_token,
    'amount_cents', l.amount_cents, 'paid_at', l.paid_at)
$$;

-- ── 7. Students (service role: the token is the authorization) ──────────────
create or replace function public.consume_booking_attempt(p_ip_hash text)
returns boolean language plpgsql security definer set search_path = public
as $$
declare v_recent int;
begin
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'bad ip hash' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('booking_attempt:' || p_ip_hash));
  delete from public.booking_attempts where attempted_at < now() - interval '1 day';
  select count(*) into v_recent from public.booking_attempts
   where ip_hash = p_ip_hash and attempted_at > now() - interval '1 hour';
  if v_recent >= 10 then return false; end if;
  insert into public.booking_attempts (ip_hash) values (p_ip_hash);
  return true;
end;
$$;

-- What the booking page needs. Taken times carry no names. NULL for a wrong
-- link, a reset link or a disabled tutor.
create or replace function public.get_booking_page(p_link_token text)
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'tutor_name', p.full_name, 'avatar_url', t.avatar_url, 'accepting', s.accepting, 'timezone', s.timezone,
    'weekly_hours', s.weekly_hours, 'cancel_notice_hours', s.cancel_notice_hours,
    'last_day', public._booking_horizon(s.timezone),
    'days_off', (select coalesce(jsonb_agg(d.day), '[]') from public.booking_days_off d
                  where d.tutor_id = s.tutor_id and d.day >= current_date - 1),
    'busy', (select coalesce(jsonb_agg(jsonb_build_array(l.starts_at, l.ends_at) order by l.starts_at), '[]')
               from public.booking_lessons l
              where l.tutor_id = s.tutor_id and l.status in ('held', 'scheduled') and l.ends_at > now()))
    from public.booking_settings s
    join public.tutor_profiles t on t.id = s.tutor_id
    join public.profiles p on p.id = s.tutor_id
   where s.link_token = p_link_token and p.status = 'enabled' and t.partner_id is null
$$;

create or replace function public.request_booking(
  p_link_token text, p_name text, p_date date, p_time time, p_duration_min int, p_weekly boolean
)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  s         public.booking_settings%rowtype;
  v_name    text := public._clean_booking_name(p_name);
  v_min     int  := (extract(epoch from p_time) / 60)::int;
  v_dow     int  := extract(isodow from p_date)::int - 1;
  v_step    int;
  v_until   date;
  v_booking uuid;
  v_token   text := public._booking_token();
  v_skipped jsonb;
begin
  select bs.* into s from public.booking_settings bs
    join public.profiles p on p.id = bs.tutor_id
   where bs.link_token = p_link_token and p.status = 'enabled';
  if not found then raise exception 'This booking link no longer works.' using errcode = 'P0002', hint = 'bad_link'; end if;
  perform public._lock_bookings(s.tutor_id);

  -- Re-read under the lock: the tutor may have just reset the link or paused.
  select * into s from public.booking_settings where tutor_id = s.tutor_id and link_token = p_link_token;
  if not found then raise exception 'This booking link no longer works.' using errcode = 'P0002', hint = 'bad_link'; end if;
  if not s.accepting then
    raise exception 'This tutor is not taking bookings right now.' using errcode = '22023', hint = 'paused';
  end if;

  if p_date is null or p_time is null or p_duration_min is null or p_duration_min < 30 or p_duration_min % 30 <> 0
     or v_min % 30 <> 0 or extract(second from p_time) <> 0 or v_min + p_duration_min > 1440
     or (p_date + p_time) at time zone s.timezone <= now()
     or p_date > public._booking_horizon(s.timezone) then
    raise exception 'Choose a time in the future.' using errcode = '22023', hint = 'bad_time';
  end if;

  -- Every 30 minutes asked for must sit inside the tutor's hours.
  for v_step in select generate_series(v_min, v_min + p_duration_min - 30, 30) loop
    if not exists (select 1 from jsonb_array_elements(s.weekly_hours) h
                    where (h->>'d')::int = v_dow and (h->>'s')::int <= v_step and (h->>'e')::int >= v_step + 30) then
      raise exception 'The tutor is not available at that time.' using errcode = '22023', hint = 'slot_taken';
    end if;
  end loop;

  if (select count(*) from public.bookings b where b.tutor_id = s.tutor_id and b.status = 'pending'
        and exists (select 1 from public.booking_lessons l where l.booking_id = b.id and l.starts_at > now())) >= 20 then
    raise exception 'This tutor has a lot of requests waiting. Please contact them directly.'
      using errcode = '22023', hint = 'too_many_pending';
  end if;

  v_until := case when p_weekly then public._booking_horizon(s.timezone) else p_date end;
  insert into public.bookings (tutor_id, requested_name, status, source, weekly, start_date, start_time, duration_min,
                               timezone, lesson_token, generated_until)
  values (s.tutor_id, v_name, 'pending', 'student', coalesce(p_weekly, false), p_date, p_time, p_duration_min,
          s.timezone, v_token, v_until)
  returning id into v_booking;

  v_skipped := public._create_booking_lessons(v_booking, p_date, v_until, true);
  if v_skipped @> to_jsonb(p_date) then
    raise exception 'Someone has just taken that time.' using errcode = '23P01', hint = 'slot_taken';
  end if;
  return jsonb_build_object('tutor_id', s.tutor_id, 'token', v_token, 'name', v_name, 'timezone', s.timezone,
    'starts_at', (p_date + p_time) at time zone s.timezone, 'skipped', v_skipped);
end;
$$;

create or replace function public.get_lesson_page(p_lesson_token text)
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'tutor_name', p.full_name, 'name', coalesce(st.name, b.requested_name), 'status', b.status, 'weekly', b.weekly,
    'timezone', b.timezone, 'duration_min', b.duration_min, 'start_date', b.start_date,
    'start_time', to_char(b.start_time, 'HH24:MI'),
    'cancel_notice_hours', coalesce(s.cancel_notice_hours, 24),
    'skipped', case when b.status in ('pending', 'accepted') then public._booking_skipped(b.id) else '[]' end,
    'lessons', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'starts_at', l.starts_at, 'ends_at', l.ends_at,
                       'status', l.status, 'cancelled_by', l.cancelled_by) order by l.starts_at), '[]')
                  from public.booking_lessons l where l.booking_id = b.id and l.ends_at > now()))
    from public.bookings b
    join public.profiles p on p.id = b.tutor_id
    left join public.booking_students st on st.id = b.student_id
    left join public.booking_settings s on s.tutor_id = b.tutor_id
   where b.lesson_token = p_lesson_token
$$;

-- p_lesson_id NULL = the whole booking (withdraw a request, or end a weekly
-- one). An accepted lesson can be cancelled only before the tutor's notice
-- cutoff; ending a weekly booking keeps any lesson already inside it.
create or replace function public.cancel_booking_as_student(p_lesson_token text, p_lesson_id uuid)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  b        public.bookings%rowtype;
  v_cutoff timestamptz;
  v_first  timestamptz;
  v_count  int;
  v_kept   int;
begin
  select * into b from public.bookings where lesson_token = p_lesson_token;
  if not found then raise exception 'This lesson link does not work.' using errcode = 'P0002', hint = 'bad_link'; end if;
  perform public._lock_bookings(b.tutor_id);
  select * into b from public.bookings where id = b.id for update;

  if b.status = 'pending' then
    update public.bookings set status = 'withdrawn', closed_at = now() where id = b.id;
    select min(starts_at) into v_first from public.booking_lessons where booking_id = b.id;
    delete from public.booking_lessons where booking_id = b.id;
    return jsonb_build_object('applied', true, 'kind', 'withdrawn', 'tutor_id', b.tutor_id,
      'name', b.requested_name, 'starts_at', v_first, 'timezone', b.timezone, 'kept', 0);
  elsif b.status <> 'accepted' then
    return jsonb_build_object('applied', false, 'status', b.status);
  end if;

  select now() + make_interval(hours => coalesce((select cancel_notice_hours from public.booking_settings
                                                    where tutor_id = b.tutor_id), 24)) into v_cutoff;
  with c as (
    update public.booking_lessons set status = 'cancelled', cancelled_by = 'student'
     where booking_id = b.id and status = 'scheduled' and starts_at > now() and starts_at >= v_cutoff
       and (p_lesson_id is null or id = p_lesson_id)
    returning starts_at
  )
  select count(*), min(starts_at) into v_count, v_first from c;
  select count(*) into v_kept from public.booking_lessons
   where booking_id = b.id and status = 'scheduled' and starts_at > now();

  if v_count = 0 and (p_lesson_id is not null or not b.weekly) then
    raise exception 'It is too late to cancel this lesson here. Please contact your tutor.'
      using errcode = '22023', hint = 'too_late';
  end if;
  if p_lesson_id is null or not b.weekly then
    update public.bookings set status = 'cancelled', closed_at = now() where id = b.id;
  end if;
  return jsonb_build_object('applied', true,
    'kind', case when p_lesson_id is null and b.weekly then 'ended' else 'cancelled' end,
    'tutor_id', b.tutor_id, 'name', (select name from public.booking_students where id = b.student_id),
    'starts_at', v_first, 'timezone', b.timezone,
    'kept', case when p_lesson_id is null then v_kept else 0 end);
end;
$$;

-- ── 8. The daily job (service role) ─────────────────────────────────────────
-- Extends weekly bookings to the horizon, closes one-off requests whose time
-- passed, and removes unanswered or refused requests after 30 days (the tutor
-- never sees them again, so nobody else could delete those names).
create or replace function public.run_booking_upkeep()
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  r          record;
  v_until    date;
  v_next     date;
  v_extended int := 0;
  v_lapsed   int;
  v_purged   int;
begin
  for r in select id, tutor_id from public.bookings
            where weekly and status in ('pending', 'accepted') and generated_until < public._booking_horizon(timezone)
            order by tutor_id, created_at loop
    perform public._lock_bookings(r.tutor_id);
    select start_date + ((generated_until - start_date) / 7 + 1) * 7, public._booking_horizon(timezone)
      into v_next, v_until
      from public.bookings where id = r.id and status in ('pending', 'accepted');
    continue when not found;
    if v_next <= v_until then
      perform public._create_booking_lessons(r.id, v_next, v_until, true);
      v_extended := v_extended + 1;
    end if;
    update public.bookings set generated_until = v_until where id = r.id;
  end loop;

  with x as (
    update public.bookings b set status = 'lapsed', closed_at = now()
     where b.status = 'pending' and not b.weekly
       and not exists (select 1 from public.booking_lessons l where l.booking_id = b.id and l.starts_at > now())
    returning id
  ), d as (
    delete from public.booking_lessons where booking_id in (select id from x)
  )
  select count(*) into v_lapsed from x;

  delete from public.bookings
   where status in ('declined', 'withdrawn', 'lapsed') and closed_at < now() - interval '30 days';
  get diagnostics v_purged = row_count;
  return jsonb_build_object('extended', v_extended, 'lapsed', v_lapsed, 'purged', v_purged);
end;
$$;

-- ── 9. Grants ───────────────────────────────────────────────────────────────
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname as name
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in (
       '_booking_token', '_booking_horizon', '_lock_bookings', '_require_booking_tutor', '_clean_booking_name',
       '_create_booking_lessons', '_booking_student', '_booking_skipped', '_lesson_json',
       'save_booking_settings', 'reset_booking_link', 'set_booking_days_off', 'accept_booking', 'decline_bookings',
       'add_tutor_lesson', 'cancel_booking_lesson', 'end_booking', 'set_lesson_paid', 'set_lesson_amount',
       'add_booking_homework', 'set_homework_done', 'delete_booking_homework', 'rename_booking_student',
       'move_booking_to_student', 'delete_booking_student', 'get_my_schedule',
       'consume_booking_attempt', 'get_booking_page', 'request_booking', 'get_lesson_page',
       'cancel_booking_as_student', 'run_booking_upkeep')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.name in ('consume_booking_attempt', 'get_booking_page', 'request_booking', 'get_lesson_page',
                  'cancel_booking_as_student', 'run_booking_upkeep') then
      execute format('grant execute on function %s to service_role', f.sig);
    elsif left(f.name, 1) <> '_' then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;

commit;
