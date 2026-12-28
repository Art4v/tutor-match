-- 0091: a student can request several lessons at once (single additive file).
--
-- request_bookings saves up to 10 requests in one transaction, all or nothing,
-- by calling request_booking (0090) for each, so every check stays in one place.
-- Each lesson is its own booking: its own private page, and its own accept or
-- decline.
--
-- p_items is [{ "date": "2027-01-05", "time": "16:30", "duration": 90, "weekly": false }].
-- An error is request_booking's own, with the item's 0-based position as DETAIL
-- so the page can say which time went.
--
-- Safe with the previous app. Deploy order: 0090 -> 0091 -> app.

begin;

create or replace function public.request_bookings(p_link_token text, p_name text, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_item   jsonb;
  v_pos    int;
  v_one    jsonb;
  v_out    jsonb := '[]'::jsonb;
  v_state  text;
  v_msg    text;
  v_hint   text;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 10 then
    raise exception 'Choose between 1 and 10 lessons.' using errcode = '22023', hint = 'bad_count';
  end if;

  for v_item, v_pos in select value, (ordinality - 1)::int from jsonb_array_elements(p_items) with ordinality order by ordinality loop
    begin
      v_one := public.request_booking(
        p_link_token, p_name, (v_item->>'date')::date, (v_item->>'time')::time,
        (v_item->>'duration')::int, coalesce((v_item->>'weekly')::boolean, false));
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_hint = pg_exception_hint;
      raise exception '%', v_msg using errcode = v_state, hint = v_hint, detail = v_pos::text;
    end;
    v_out := v_out || jsonb_build_array(jsonb_build_object('token', v_one->'token', 'starts_at', v_one->'starts_at'));
  end loop;

  return jsonb_build_object('tutor_id', v_one->'tutor_id', 'name', v_one->'name', 'timezone', v_one->'timezone', 'lessons', v_out);
end;
$$;

revoke all on function public.request_bookings(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.request_bookings(text, text, jsonb) to service_role;

commit;
