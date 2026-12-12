-- ============================================================================
-- tutormatch — 0084: History for an avatar imported from a URL
-- ----------------------------------------------------------------------------
-- HOW TO APPLY:
--   Supabase Studio -> SQL Editor -> paste the contents of this file -> Run.
--
-- DEPENDS ON: 0001..0083 (in order).
--
-- DEPLOY ORDER: 0084 -> app.
--   Single additive file, safe with the previous app: it calls
--   admin_save_managed_tutor_profile with three named arguments, which the new
--   four-argument function accepts (the fourth defaults to null). The new app
--   passes the fourth only when an admin saves an imported photo.
--
-- WHAT THIS IS:
--   Admins setting up a managed tutor can import the tutor's photo from a URL
--   (/api/admin/managed-tutors/import-avatar, lib/imageImport.js). The import
--   itself writes nothing; the photo is uploaded and saved by the ordinary
--   header Save, through this RPC. History rows are written only in SQL
--   (_log_admin_action, revoked from clients), so the save RPC is what has to
--   record the import, in the same transaction as the change it describes.
--
--   p_avatar_import is { "source_url": text, "image_url": text }, supplied by
--   the admin's editor. It is provenance for the log, not a check: the photo
--   itself is still validated by _valid_profile_image (in the tutor's own
--   profile-images folder) exactly as for an upload.
--
--   Logging, when the save changed something:
--     * the avatar changed and an import was passed -> 'managed_avatar_imported'
--       with the source in details;
--     * anything else changed too (or no import)    -> 'managed_profile_edited',
--       as before.
--   Nothing about stage, visibility, verification or notifications changes:
--   this is still only a save, and it emails nobody.
-- ============================================================================

begin;

-- 1. History action ---------------------------------------------------------------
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
  'managed_avatar_imported'
));

-- 2. The save RPC -----------------------------------------------------------------
-- Dropped and re-created rather than overloaded: two functions that both accept
-- three named arguments would make PostgREST's call ambiguous.
drop function if exists public.admin_save_managed_tutor_profile(uuid, jsonb, timestamptz);

create or replace function public.admin_save_managed_tutor_profile(
  p_tutor_id            uuid,
  p_payload             jsonb,
  p_expected_updated_at timestamptz default null,
  p_avatar_import       jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name           text;
  v_profile        jsonb := coalesce(p_payload -> 'profile', '{}'::jsonb);
  v_avatar         text;
  v_banner         text;
  v_updated_at     timestamptz;
  v_before         jsonb;
  v_after          jsonb;
  v_result         jsonb;
  v_changed        boolean;
  v_source_url     text;
  v_image_url      text;
  v_imported       boolean := false;
  v_other_changed  boolean;
begin
  perform public._require_admin();
  v_name := public._require_managed_tutor(p_tutor_id);
  perform public._assert_managed_editable(p_tutor_id);

  select avatar_url, banner_url, updated_at into v_avatar, v_banner, v_updated_at
    from public.tutor_profiles where id = p_tutor_id;
  if p_expected_updated_at is not null and v_updated_at is distinct from p_expected_updated_at then
    raise exception 'This profile changed since you opened it. Reload the page to get the latest version, then save your change again.'
      using errcode = '22023', hint = 'stale_profile';
  end if;
  if not public._valid_profile_image(nullif(v_profile ->> 'avatar_url', ''), v_avatar, p_tutor_id)
     or not public._valid_profile_image(nullif(v_profile ->> 'banner_url', ''), v_banner, p_tutor_id) then
    raise exception 'That photo could not be saved. Please upload it again.'
      using errcode = '22023', hint = 'invalid_image_url';
  end if;

  v_before := public._tutor_snapshot(p_tutor_id);
  if p_payload ? 'full_name' then
    perform public._apply_tutor_name(p_tutor_id, p_payload ->> 'full_name');
  end if;
  v_result := public._apply_tutor_payload(p_tutor_id, p_payload, false);
  v_after := public._tutor_snapshot(p_tutor_id);
  v_changed := v_after is distinct from v_before;

  -- Only an https source counts; anything else is logged as a plain edit.
  if jsonb_typeof(p_avatar_import) = 'object' then
    v_source_url := left(nullif(btrim(p_avatar_import ->> 'source_url'), ''), 2048);
    v_image_url  := left(nullif(btrim(p_avatar_import ->> 'image_url'), ''), 2048);
    if v_source_url not like 'https://%' then v_source_url := null; end if;
    if v_image_url is not null and v_image_url not like 'https://%' then v_image_url := null; end if;
  end if;
  v_imported := v_source_url is not null
    and (v_after #>> '{profile,avatar_url}') is not null
    and (v_after #>> '{profile,avatar_url}') is distinct from (v_before #>> '{profile,avatar_url}');
  v_other_changed := (v_after #- '{profile,avatar_url}') is distinct from (v_before #- '{profile,avatar_url}');

  if v_changed then
    update public.tutor_profiles set admin_edited_at = now() where id = p_tutor_id;
    select full_name into v_name from public.profiles where id = p_tutor_id;
    if v_imported then
      perform public._log_admin_action('managed_avatar_imported', 'tutor', p_tutor_id, v_name, null,
                                       jsonb_strip_nulls(jsonb_build_object('source_url', v_source_url,
                                                                            'image_url', v_image_url)));
    end if;
    if not v_imported or v_other_changed then
      perform public._log_admin_action('managed_profile_edited', 'tutor', p_tutor_id, v_name, null);
    end if;
  end if;

  return v_result || jsonb_build_object(
    'changed', v_changed,
    'updated_at', (select updated_at from public.tutor_profiles where id = p_tutor_id)
  );
end;
$$;

revoke all     on function public.admin_save_managed_tutor_profile(uuid, jsonb, timestamptz, jsonb) from public, anon;
grant  execute on function public.admin_save_managed_tutor_profile(uuid, jsonb, timestamptz, jsonb) to authenticated;

commit;

-- PostgREST caches the function list; a new signature needs a reload.
notify pgrst, 'reload schema';
