-- ============================================================================
-- tutormatch — 0088: an admin can remove a tutor from management (single additive file)
-- ----------------------------------------------------------------------------
-- HOW TO APPLY:
--   Supabase Studio -> SQL Editor -> paste the contents of this file -> Run.
--
-- DEPENDS ON: 0001..0087 (in order).
--
-- DEPLOY ORDER: 0088 -> app. Additive: nothing the previous app calls changes.
--
-- WHAT IT DOES
--   The admin's side of opt_out_of_management. "Remove from management" on
--   /admin/managed-tutors/[id] ends setup without publishing, and the end state
--   is the same as the tutor's own opt-out (by decision):
--     * an ordinary unverified tutor: managed_at cleared, verification none,
--       visibility left as it is (a managed tutor is always hidden, so they stay
--       hidden until they publish themselves);
--     * the profile content an admin built is kept as the tutor's own;
--     * their private 0079 files and links are kept as their supporting
--       documents for a later verification request;
--     * the tutor_managed_setup row (note, documents request) is deleted.
--   A reason is required: the route notifies and emails it to the tutor.
--   Nothing remembers the removal beyond History, so Quick join can opt the
--   tutor in again (by decision).
--
--   Two admins racing (one publishes, one removes) is settled by the row lock in
--   _require_managed_tutor: the second sees a tutor who is no longer managed and
--   is refused with hint not_managed, which adminRpcErrorResponse turns into a
--   409 "not managed by MatchTutor any more", as for Publish.
-- ============================================================================

begin;

-- 1. The RPC -------------------------------------------------------------------------
create or replace function public.admin_remove_managed_tutor(p_tutor_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name    text;
  v_reason  text := public._clean_reason(p_reason);
  v_staged  text[] := '{}';
  v_payload jsonb;
begin
  perform public._require_admin();
  v_name := public._require_managed_tutor(p_tutor_id);
  if v_reason is null then
    raise exception 'Write a reason. The tutor is emailed it.' using errcode = '22023';
  end if;

  -- A managed tutor cannot open a draft since 0081, so this only catches a row
  -- left from before; kept for parity with opt_out_of_management.
  update public.tutor_profile_revisions
     set status = 'withdrawn', decided_at = now(), updated_at = now()
   where tutor_id = p_tutor_id and status in ('draft', 'pending')
  returning payload into v_payload;
  if v_payload is not null then
    v_staged := public._payload_staged_paths(v_payload);
  end if;

  delete from public.tutor_managed_setup where tutor_id = p_tutor_id;

  update public.tutor_profiles
     set managed_at = null,
         invite_materials_submitted_at = null,
         verification_status = 'none',
         verification_requested_at = null
   where id = p_tutor_id;

  perform public._log_admin_action('managed_tutor_removed', 'tutor', p_tutor_id, v_name, v_reason);
  return jsonb_build_object('applied', true, 'name', v_name, 'reason', v_reason, 'staged', to_jsonb(v_staged));
end;
$$;

-- 2. History ---------------------------------------------------------------------------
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
  'managed_tutor_removed'
));

-- Grants ------------------------------------------------------------------------------
revoke all     on function public.admin_remove_managed_tutor(uuid, text) from public, anon;
grant  execute on function public.admin_remove_managed_tutor(uuid, text) to authenticated;

commit;
