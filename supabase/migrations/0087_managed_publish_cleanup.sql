-- ============================================================================
-- tutormatch — 0087: managed publish, part 2 (removes the 0081 handoff)
-- ----------------------------------------------------------------------------
-- HOW TO APPLY:
--   Supabase Studio -> SQL Editor -> paste the contents of this file -> Run.
--
-- DEPENDS ON: 0001..0086 (in order).
--
-- DEPLOY ORDER: run ONLY after
--   1. the app that uses the 0086 RPCs is live, and
--   2. node scripts/migrate-invite-materials.mjs --apply has moved every
--      signup file and link into the 0079 store (it must report 0 left).
--   This file refuses to run while tutor_invite_materials still has rows.
--
-- AFTER IT: delete the `tutor-invite-materials` bucket in the Supabase
--   dashboard (Storage). Storage cannot be deleted from SQL
--   (storage.protect_delete), and the migration script has already emptied it.
--
-- WHAT IT DOES:
--   * Drops the 0081 handoff RPCs: admin_send_managed_setup,
--     admin_resend_managed_setup, admin_recall_managed_setup,
--     admin_verify_managed_tutor, respond_managed_setup.
--   * Drops the 0076 signup-materials store: submit_invite_materials,
--     can_upload_invite_materials and the tutor_invite_materials table.
--   * Drops the stage columns of tutor_managed_setup (stage, sent_at,
--     emailed_at, sent_by, admin_message, responded_at). change_note (the
--     tutor's last request under 0081, read-only history for admins) and
--     tutor_note stay.
--   * Re-creates get_my_managed_setup and opt_out_of_management without them.
--     Opting out keeps the tutor's 0079 files and links: they become their own
--     supporting documents for a later verification request.
--   tutor_profiles.invite_materials_submitted_at stays: it records that the
--   Quick join details step is done.
--   The admin_actions CHECK keeps the retired actions for existing History rows.
-- ============================================================================

begin;

do $$
begin
  if to_regclass('public.tutor_invite_materials') is not null
     and exists (select 1 from public.tutor_invite_materials) then
    raise exception 'tutor_invite_materials still has rows. Run node scripts/migrate-invite-materials.mjs --apply first.';
  end if;
end;
$$;

-- 1. The handoff ---------------------------------------------------------------
drop function if exists public.admin_send_managed_setup(uuid, text);
drop function if exists public.admin_resend_managed_setup(uuid);
drop function if exists public.admin_recall_managed_setup(uuid, text);
drop function if exists public.admin_verify_managed_tutor(uuid, text);
drop function if exists public.respond_managed_setup(boolean, text);

-- 2. The signup-materials store ------------------------------------------------
drop function if exists public.submit_invite_materials(jsonb, jsonb, text);
drop function if exists public.submit_invite_materials(jsonb, jsonb);
drop function if exists public.can_upload_invite_materials(uuid);
drop table if exists public.tutor_invite_materials;

-- 3. Functions that read the stage columns, re-created first --------------------
create or replace function public.get_my_managed_setup()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
           'change_note', s.change_note,
           'tutor_note', s.tutor_note,
           'docs_requested_at', s.docs_requested_at,
           'docs_request_message', s.docs_request_message,
           'docs_sent_at', s.docs_sent_at)
    from public.tutor_profiles t
    left join public.tutor_managed_setup s on s.tutor_id = t.id
   where t.id = auth.uid() and t.managed_at is not null;
$$;

-- 0081's opt out without the signup materials. `materials` stays in the result
-- (always empty) so the route's shape is unchanged.
create or replace function public.opt_out_of_management()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id      uuid := public._require_own_tutor();
  v_staged  text[] := '{}';
  v_payload jsonb;
begin
  if not exists (select 1 from public.tutor_profiles where id = v_id and managed_at is not null) then
    raise exception 'Your profile is not managed by MatchTutor.' using errcode = '22023', hint = 'not_managed';
  end if;

  update public.tutor_profile_revisions
     set status = 'withdrawn', decided_at = now(), updated_at = now()
   where tutor_id = v_id and status in ('draft', 'pending')
  returning payload into v_payload;
  if v_payload is not null then
    v_staged := public._payload_staged_paths(v_payload);
  end if;

  delete from public.tutor_managed_setup where tutor_id = v_id;

  update public.tutor_profiles
     set managed_at = null,
         invite_materials_submitted_at = null,
         verification_status = 'none',
         verification_requested_at = null
   where id = v_id;

  return jsonb_build_object('materials', '[]'::jsonb, 'staged', to_jsonb(v_staged));
end;
$$;

-- 0086's redeem touched no stage column, so it needs no change.

-- 4. The stage columns ----------------------------------------------------------
alter table public.tutor_managed_setup
  drop column if exists stage,
  drop column if exists sent_at,
  drop column if exists emailed_at,
  drop column if exists sent_by,
  drop column if exists admin_message,
  drop column if exists responded_at;

revoke all     on function public.get_my_managed_setup()  from public, anon;
revoke all     on function public.opt_out_of_management() from public, anon;
grant  execute on function public.get_my_managed_setup()  to authenticated;
grant  execute on function public.opt_out_of_management() to authenticated;

commit;
