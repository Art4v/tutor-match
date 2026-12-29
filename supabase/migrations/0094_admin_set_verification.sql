-- ============================================================================
-- tutormatch — 0094: an admin can verify or unverify a tutor directly (single additive file)
-- ----------------------------------------------------------------------------
-- HOW TO APPLY:
--   Supabase Studio -> SQL Editor -> paste the contents of this file -> Run.
--
-- DEPENDS ON: 0001..0093 (in order).
--
-- DEPLOY ORDER: 0094 -> app. Additive: nothing the previous app calls changes.
--
-- WHAT IT DOES
--   Until now the tick needed an open request (admin_decide_verification) or
--   managed Publish, and nothing removed it. admin_set_verification, behind the
--   Verification panel on /admin/users/[id], sets it with or without a request:
--     * 'verified' / 'marks': an unverified tutor becomes verified, with the
--       marks verified seal for 'marks'. An open request is settled by it. The
--       0079 / 0083 triggers flag the private files; the route deletes them.
--     * 'none': a verified tutor goes back to unverified. The 0083 trigger
--       clears the seal and the 0072 trigger cancels an open profile draft, so
--       the draft's staged files are returned for the route to delete.
--       Visibility and the live profile are untouched, and the tutor may
--       request verification again.
--   Changing only the seal of a verified tutor stays with admin_set_marks (0083).
--
--   Like admin_set_marks, it is deliberately NOT behind _assert_admin_target:
--   the admins are tutors too (by decision). A managed tutor is refused, since
--   Publish is their way in, and so is a tutoring centre's tutor.
-- ============================================================================

begin;

-- 1. The RPC -------------------------------------------------------------------------
create or replace function public.admin_set_verification(
  p_tutor_id uuid,
  p_level    text,
  p_reason   text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status    text;
  v_partner   uuid;
  v_managed   timestamptz;
  v_confirmed timestamptz;
  v_name      text;
  v_slug      text;
  v_marks     boolean := coalesce(p_level = 'marks', false);
  v_new       text;
  v_payload   jsonb;
  v_staged    text[] := '{}';
begin
  perform public._require_admin();
  if p_level is null or p_level not in ('none', 'verified', 'marks') then
    raise exception 'unknown decision' using errcode = '22023';
  end if;

  select t.verification_status, t.partner_id, t.managed_at, t.email_confirmed_at, p.full_name, t.slug
    into v_status, v_partner, v_managed, v_confirmed, v_name, v_slug
    from public.tutor_profiles t join public.profiles p on p.id = t.id
   where t.id = p_tutor_id
   for update of t;
  if not found then
    raise exception 'tutor not found' using errcode = 'P0002';
  end if;
  if v_partner is not null then
    raise exception 'A tutoring centre''s tutor is not verified individually.' using errcode = '22023';
  end if;
  if v_managed is not null then
    raise exception 'This tutor is in managed setup. Publish their profile to verify them.' using errcode = '22023';
  end if;

  -- Another admin got there first (or it was already so).
  if (p_level = 'none') = (v_status <> 'verified') then
    return jsonb_build_object('applied', false, 'status', v_status);
  end if;

  if p_level = 'none' then
    v_new := 'none';
    -- Read before the update: its trigger cancels the draft.
    select payload into v_payload
      from public.tutor_profile_revisions
     where tutor_id = p_tutor_id and status in ('draft', 'pending');
    if v_payload is not null then
      v_staged := public._payload_staged_paths(v_payload);
    end if;

    update public.tutor_profiles
       set verification_status       = 'none',
           verification_requested_at = null
     where id = p_tutor_id;
  else
    v_new := 'verified';
    if v_confirmed is null then
      raise exception 'This tutor has not confirmed their email yet.' using errcode = '22023';
    end if;

    update public.tutor_profiles
       set verification_status = 'verified',
           marks_status        = case when v_marks then 'verified' else 'none' end,
           marks_requested_at  = null
     where id = p_tutor_id;
  end if;

  perform public._log_admin_action(
    case when p_level = 'none' then 'verification_removed' else 'verification_approved' end,
    'tutor', p_tutor_id, v_name, p_reason,
    jsonb_build_object('direct', true) || case when v_marks then jsonb_build_object('marks', true) else '{}'::jsonb end);

  return jsonb_build_object('applied', true, 'status', v_new, 'marks', v_marks,
                            'name', v_name, 'slug', v_slug, 'staged', to_jsonb(v_staged),
                            'reason', public._clean_reason(p_reason));
end;
$$;

-- 2. History ---------------------------------------------------------------------------
-- The 0088 list plus verification_removed.
alter table public.admin_actions drop constraint if exists admin_actions_action_check;
alter table public.admin_actions add constraint admin_actions_action_check check (action in (
  'verification_approved', 'verification_rejected',
  'review_approved', 'review_rejected',
  'report_disable_reported', 'report_disable_reporter',
  'report_dismiss', 'report_remove_review',
  'revision_approved', 'revision_rejected',
  'account_disabled', 'account_enabled',
  'author_granted', 'author_revoked',
  'company_invited', 'company_link_issued',
  'company_hidden', 'company_shown', 'company_deleted',
  'tutor_invite_rotated', 'managed_profile_edited', 'managed_visibility_set',
  'managed_document_changed', 'verification_set', 'managed_setup_done',
  'managed_setup_sent', 'managed_setup_resent', 'managed_setup_recalled', 'managed_tutor_verified',
  'marks_granted', 'marks_declined', 'marks_revoked',
  'managed_avatar_imported',
  'managed_tutor_published', 'managed_documents_requested',
  'managed_tutor_removed',
  'verification_removed'
));

-- Grants ------------------------------------------------------------------------------
revoke all     on function public.admin_set_verification(uuid, text, text) from public, anon;
grant  execute on function public.admin_set_verification(uuid, text, text) to authenticated;

commit;
