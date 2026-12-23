-- ============================================================================
-- tutormatch — 0086: managed tutors are published by an admin (part 1, additive)
-- ----------------------------------------------------------------------------
-- HOW TO APPLY:
--   Supabase Studio -> SQL Editor -> paste the contents of this file -> Run.
--
-- DEPENDS ON: 0001..0085 (in order).
--
-- DEPLOY ORDER: 0086 -> app -> node scripts/migrate-invite-materials.mjs --apply
--   -> 0087. This file is additive: every RPC the previous app calls keeps
--   working (the 0081 send / resend / recall / verify / respond functions and
--   submit_invite_materials stay until 0087).
--
-- THE MODEL:
--   0081 ended managed setup with a handoff: Send, the tutor approves, then
--   Verify tutor. That handoff is gone. An admin builds the hidden profile and
--   presses Publish (admin_publish_managed_tutor), which in one transaction
--   makes it verified, optionally grants the marks verified seal (0083), makes
--   it public and releases the tutor. From then on they are an ordinary
--   verified tutor whose edits are reviewed drafts (0072).
--
--   Before Publish the tutor's profile stays hidden and read-only for them
--   (the 0082 CHECK is unchanged). They keep their note for the team, and can
--   add or remove private files AND links at any time in the 0079 store, which
--   replaces the Quick join signup materials (0076). An admin can ask for more
--   with admin_request_managed_documents; that never blocks Publish.
--
--   Links join the 0079 store for every tutor, so an ordinary verification or
--   seal request can carry them too. Caps: 10 files and 5 links.
--
-- WHAT IS IN THIS FILE:
--   1. tutor_verification_documents gains links; the tutor and service-role
--      RPCs learn about them.
--   2. The 0079 lock stops refusing managed tutors.
--   3. Request documents: columns on tutor_managed_setup + two RPCs.
--   4. admin_publish_managed_tutor.
--   5. finish_quick_join_details (replaces submit_invite_materials).
--   6. The stage stops mattering: _assert_managed_editable no longer locks,
--      redeem_tutor_invite stops writing it, every setup row goes back to
--      `setup`, get_my_managed_setup returns the request.
--   7. History.
-- ============================================================================

begin;

-- 1. Links in the private store ------------------------------------------------
alter table public.tutor_verification_documents
  add column if not exists kind  text not null default 'file',
  add column if not exists url   text,
  add column if not exists label text;

alter table public.tutor_verification_documents alter column storage_path drop not null;
alter table public.tutor_verification_documents alter column file_name drop not null;

alter table public.tutor_verification_documents drop constraint if exists tutor_verification_documents_kind;
alter table public.tutor_verification_documents add constraint tutor_verification_documents_kind check (
  (kind = 'file' and storage_path is not null and file_name is not null and url is null)
  or (kind = 'link' and storage_path is null and url is not null
      and url ~* '^https?://[^[:space:]]+$' and char_length(url) <= 500
      and (label is null or char_length(label) <= 200))
);

-- Register a link. Same gate as a file.
create or replace function public.add_verification_link(p_url text, p_label text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id    uuid := auth.uid();
  v_url   text := btrim(coalesce(p_url, ''));
  v_label text := nullif(left(btrim(regexp_replace(coalesce(p_label, ''), '[[:cntrl:]]', '', 'g')), 200), '');
  v_doc   uuid;
begin
  perform public._lock_verification_docs_editable(v_id);

  if v_url !~* '^https?://[^[:space:]]+$' or char_length(v_url) > 500 then
    raise exception 'Links must start with http:// or https:// (500 characters at most).' using errcode = '22023';
  end if;
  if (select count(*) from public.tutor_verification_documents
       where tutor_id = v_id and kind = 'link' and purge_requested_at is null) >= 5 then
    raise exception 'You can add up to 5 links.' using errcode = '22023';
  end if;

  insert into public.tutor_verification_documents (tutor_id, kind, url, label)
  values (v_id, 'link', v_url, v_label)
  returning id into v_doc;
  return v_doc;
end;
$$;

-- 0079's add, counting files only (links have their own cap).
create or replace function public.add_verification_document(p_path text, p_file_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id   uuid := auth.uid();
  v_name text;
  v_doc  uuid;
begin
  perform public._lock_verification_docs_editable(v_id);

  if p_path is null or p_path !~ ('^' || v_id::text || '/[^/]+$')
     or not exists (select 1 from storage.objects
                     where bucket_id = 'verification-documents' and name = p_path) then
    raise exception 'That file has not finished uploading.' using errcode = '22023';
  end if;

  if (select count(*) from public.tutor_verification_documents
       where tutor_id = v_id and kind = 'file') >= 10 then
    raise exception 'You can attach up to 10 documents.' using errcode = '22023';
  end if;

  v_name := left(btrim(regexp_replace(coalesce(p_file_name, ''), '[[:cntrl:]]', '', 'g')), 200);
  if v_name = '' then
    v_name := 'Document';
  end if;

  insert into public.tutor_verification_documents (tutor_id, kind, storage_path, file_name)
  values (v_id, 'file', p_path, v_name)
  returning id into v_doc;

  return v_doc;
end;
$$;

-- 0079's remove, for a link too. Returns the file's path, or NULL for a link,
-- so the route removes a storage object only when there is one.
create or replace function public.remove_verification_document(p_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id   uuid := auth.uid();
  v_path text;
begin
  perform public._lock_verification_docs_editable(v_id);

  delete from public.tutor_verification_documents
   where id = p_id and tutor_id = v_id
  returning storage_path into v_path;

  if not found then
    raise exception 'Document not found.' using errcode = 'P0002';
  end if;
  return v_path;
end;
$$;

-- The return types change, so drop and re-create (a RETURNS TABLE cannot change
-- under CREATE OR REPLACE), then re-grant.
drop function if exists public.list_my_verification_documents();
create function public.list_my_verification_documents()
returns table (id uuid, kind text, storage_path text, file_name text, url text, label text, uploaded_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select d.id, d.kind, d.storage_path, d.file_name, d.url, d.label, d.uploaded_at
    from public.tutor_verification_documents d
   where d.tutor_id = auth.uid() and d.purge_requested_at is null
   order by d.uploaded_at, d.id;
$$;

drop function if exists public.list_tutor_verification_documents(uuid);
create function public.list_tutor_verification_documents(p_tutor_id uuid)
returns table (id uuid, kind text, storage_path text, file_name text, url text, label text,
               uploaded_at timestamptz, purge_requested_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select d.id, d.kind, d.storage_path, d.file_name, d.url, d.label, d.uploaded_at, d.purge_requested_at
    from public.tutor_verification_documents d
   where d.tutor_id = p_tutor_id
   order by d.uploaded_at, d.id;
$$;

-- delete_flagged_verification_documents (0079) already deletes by id, so link
-- rows go with the files; it needs no change.

revoke all     on function public.add_verification_link(text, text)          from public, anon;
revoke all     on function public.list_my_verification_documents()           from public, anon;
revoke all     on function public.list_tutor_verification_documents(uuid)    from public, anon, authenticated;
grant  execute on function public.add_verification_link(text, text)          to authenticated;
grant  execute on function public.list_my_verification_documents()           to authenticated;
grant  execute on function public.list_tutor_verification_documents(uuid)    to service_role;

-- 2. Managed tutors may use the store ------------------------------------------
-- 0083's body without the managed refusal. A managed tutor is never pending or
-- verified (0082 CHECK), so they always pass the status checks below.
create or replace function public._lock_verification_docs_editable(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status  text;
  v_marks   text;
  v_partner uuid;
  v_account text;
begin
  if p_id is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;

  select t.verification_status, t.marks_status, t.partner_id, p.status
    into v_status, v_marks, v_partner, v_account
    from public.tutor_profiles t join public.profiles p on p.id = t.id
   where t.id = p_id
   for update of t;

  if not found then
    raise exception 'No tutor profile.' using errcode = '22023';
  end if;
  if v_account <> 'enabled' then
    raise exception 'Your account is disabled.' using errcode = '22023';
  end if;
  if v_partner is not null then
    raise exception 'This profile is managed, so documents can''t be changed here.' using errcode = '22023';
  end if;
  if v_status = 'pending' or (v_status = 'verified' and v_marks = 'pending') then
    raise exception 'Your documents are locked while your request is under review.' using errcode = '22023';
  end if;
  if v_status = 'verified' and v_marks = 'verified' then
    raise exception 'Your marks are already verified.' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public._lock_verification_docs_editable(uuid) from public, anon, authenticated;

-- 3. Request documents -----------------------------------------------------------
alter table public.tutor_managed_setup
  add column if not exists docs_requested_at    timestamptz,
  add column if not exists docs_request_message text,
  add column if not exists docs_requested_by    uuid references public.profiles(id) on delete set null,
  add column if not exists docs_sent_at         timestamptz;

alter table public.tutor_managed_setup drop constraint if exists tutor_managed_setup_docs_message_len;
alter table public.tutor_managed_setup add constraint tutor_managed_setup_docs_message_len
  check (docs_request_message is null or char_length(docs_request_message) <= 500);

-- Ask the tutor for more documentation. The route notifies and emails them.
-- A new request replaces an open one.
create or replace function public.admin_request_managed_documents(p_tutor_id uuid, p_message text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name    text;
  v_message text := public._clean_reason(p_message);
begin
  perform public._require_admin();
  v_name := public._require_managed_tutor(p_tutor_id);
  if v_message is null then
    raise exception 'Write a message telling the tutor what to send.' using errcode = '22023';
  end if;

  insert into public.tutor_managed_setup (tutor_id, docs_requested_at, docs_request_message, docs_requested_by)
  values (p_tutor_id, now(), v_message, auth.uid())
  on conflict (tutor_id) do update
    set docs_requested_at = now(), docs_request_message = v_message,
        docs_requested_by = auth.uid(), updated_at = now();

  perform public._log_admin_action('managed_documents_requested', 'tutor', p_tutor_id, v_name, v_message);
  return jsonb_build_object('applied', true, 'name', v_name, 'message', v_message);
end;
$$;

-- The tutor's "Send to team": they have added what they want us to see. Returns
-- whether it answers an open request, for the admins' email.
create or replace function public.notify_managed_documents_sent()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id        uuid := public._require_own_tutor();
  v_requested timestamptz;
  v_sent      timestamptz;
begin
  perform 1 from public.tutor_profiles where id = v_id and managed_at is not null for update;
  if not found then
    raise exception 'Your profile is not managed by MatchTutor.' using errcode = '22023', hint = 'not_managed';
  end if;

  select docs_requested_at, docs_sent_at into v_requested, v_sent
    from public.tutor_managed_setup where tutor_id = v_id for update;

  insert into public.tutor_managed_setup (tutor_id, docs_sent_at) values (v_id, now())
  on conflict (tutor_id) do update set docs_sent_at = now(), updated_at = now();

  return jsonb_build_object(
    'answers_request', v_requested is not null and (v_sent is null or v_sent < v_requested),
    'name', (select full_name from public.profiles where id = v_id));
end;
$$;

-- 4. Publish ------------------------------------------------------------------------
-- The end of management. From any pre-publish state: verified (and the seal when
-- p_marks), public and released, in one UPDATE, so the 0082 CHECK (managed =>
-- hidden and unverified) and the 0083 CHECK (seal => verified) both hold on the
-- row it leaves. Reaching verified (and the seal) fires the 0079 / 0083 flag
-- triggers, so the private files are marked for the route to delete.
create or replace function public.admin_publish_managed_tutor(
  p_tutor_id uuid,
  p_marks    boolean default false,
  p_reason   text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name      text;
  v_confirmed timestamptz;
  v_slug      text;
  v_paths     text[] := '{}';
  v_marks     boolean := coalesce(p_marks, false);
begin
  perform public._require_admin();
  v_name := public._require_managed_tutor(p_tutor_id);

  select email_confirmed_at, slug into v_confirmed, v_slug
    from public.tutor_profiles where id = p_tutor_id;
  if v_confirmed is null then
    raise exception 'this tutor has not confirmed their email yet' using errcode = '22023';
  end if;

  -- Signup materials left in the 0076 store (only until the migration script
  -- and 0087 retire it). The route deletes the files.
  if to_regclass('public.tutor_invite_materials') is not null then
    execute $q$
      with gone as (
        delete from public.tutor_invite_materials where tutor_id = $1
        returning storage_path
      )
      select coalesce(array_agg(storage_path) filter (where storage_path is not null), '{}'::text[]) from gone
    $q$ into v_paths using p_tutor_id;
  end if;
  delete from public.tutor_managed_setup where tutor_id = p_tutor_id;

  update public.tutor_profiles
     set verification_status = 'verified',
         verification_requested_at = null,
         marks_status = case when v_marks then 'verified' else 'none' end,
         marks_requested_at = null,
         visibility = 'public',
         managed_at = null,
         invite_materials_submitted_at = null,
         updated_at = now()
   where id = p_tutor_id;

  perform public._log_admin_action('managed_tutor_published', 'tutor', p_tutor_id, v_name, p_reason,
                                   jsonb_build_object('marks', v_marks));
  return jsonb_build_object('applied', true, 'status', 'verified', 'marks', v_marks,
                            'name', v_name, 'slug', v_slug,
                            'reason', public._clean_reason(p_reason), 'materials', to_jsonb(v_paths));
end;
$$;

-- 5. Quick join details ----------------------------------------------------------------
-- Files and links now go straight into the 0079 store as they are added, so
-- the details step only records the optional note and that the step is done.
-- Returns whether the note changed, so the route alerts the admins only then.
create or replace function public.finish_quick_join_details(p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id   uuid := public._require_own_tutor();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_old  text;
begin
  perform 1 from public.tutor_profiles where id = v_id and managed_at is not null for update;
  if not found then
    raise exception 'Your profile is not managed by MatchTutor.' using errcode = '22023', hint = 'not_managed';
  end if;
  if char_length(v_note) > 2000 then
    raise exception 'Your note can be 2000 characters at most.' using errcode = '22023';
  end if;

  update public.tutor_profiles
     set invite_materials_submitted_at = coalesce(invite_materials_submitted_at, now())
   where id = v_id;

  if v_note is null then
    return jsonb_build_object('changed', false, 'note', null);
  end if;

  select tutor_note into v_old from public.tutor_managed_setup where tutor_id = v_id;
  if v_old is not distinct from v_note then
    return jsonb_build_object('changed', false, 'note', v_note);
  end if;

  insert into public.tutor_managed_setup (tutor_id, tutor_note, tutor_note_updated_at)
  values (v_id, v_note, now())
  on conflict (tutor_id) do update
    set tutor_note = excluded.tutor_note, tutor_note_updated_at = now(), updated_at = now();
  return jsonb_build_object('changed', true, 'note', v_note);
end;
$$;

-- 6. The stage stops mattering ------------------------------------------------------
-- Admins may edit a managed profile at any time before Publish. Kept as a
-- function (the four managed edit RPCs call it); _require_managed_tutor, which
-- they call first, is the real check.
create or replace function public._assert_managed_editable(p_tutor_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  return;
end;
$$;

revoke all on function public._assert_managed_editable(uuid) from public, anon, authenticated;

-- 0081's redeem without the stage columns (0087 drops them). A re-join clears
-- any old documents request; the tutor's note stays.
create or replace function public.redeem_tutor_invite(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role         public.user_role;
  v_name         text;
  v_status       text;
  v_is_admin     boolean;
  v_partner      uuid;
  v_managed      timestamptz;
  v_verification text;
  v_confirmed_at timestamptz;
  v_created      boolean := false;
begin
  if p_user_id is null then
    raise exception 'no account' using errcode = '22023';
  end if;

  select role, full_name, status, is_admin into v_role, v_name, v_status, v_is_admin
    from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'no profile for that account' using errcode = 'P0002';
  end if;
  if v_status <> 'enabled' then
    raise exception 'This account is disabled.' using errcode = '42501', hint = 'disabled';
  end if;
  if v_is_admin then
    raise exception 'Admin accounts cannot be managed.' using errcode = '22023', hint = 'admin_account';
  end if;

  if v_role is null then
    update public.profiles set role = 'tutor' where id = p_user_id;
    select email_confirmed_at into v_confirmed_at from auth.users where id = p_user_id;
    insert into public.tutor_profiles (id, slug, email_confirmed_at, visibility, onboarded)
    values (p_user_id, p_user_id::text, v_confirmed_at, 'hidden', true);
    perform public._assign_tutor_slug(p_user_id, v_name);
    v_created := true;
  elsif v_role <> 'tutor' then
    raise exception 'Only tutor accounts can be managed.' using errcode = '22023', hint = 'wrong_role';
  end if;

  select partner_id, managed_at, verification_status into v_partner, v_managed, v_verification
    from public.tutor_profiles where id = p_user_id for update;
  if v_partner is not null then
    raise exception 'Only tutor accounts can be managed.' using errcode = '22023', hint = 'wrong_role';
  end if;
  if v_managed is not null then
    return jsonb_build_object('created', false, 'already', true, 'name', v_name);
  end if;
  if v_verification = 'verified' then
    raise exception 'Quick join is for tutors who are not verified yet.'
      using errcode = '22023', hint = 'already_verified';
  end if;

  -- A pending request leaves the Verification queue: Publish is the only way a
  -- managed tutor is verified.
  update public.tutor_profiles
     set managed_at = now(),
         invite_materials_submitted_at = null,
         onboarded = true,
         visibility = 'hidden',
         verification_status = case when verification_status = 'pending' then 'none' else verification_status end,
         verification_requested_at = null
   where id = p_user_id;

  insert into public.tutor_managed_setup (tutor_id) values (p_user_id)
  on conflict (tutor_id) do update
    set docs_requested_at = null, docs_request_message = null, docs_requested_by = null,
        docs_sent_at = null, updated_at = now();

  return jsonb_build_object('created', v_created, 'already', false, 'name', v_name);
end;
$$;

revoke all     on function public.redeem_tutor_invite(uuid) from public, anon, authenticated;
grant  execute on function public.redeem_tutor_invite(uuid) to service_role;

-- Everyone mid-handoff goes back to one pre-publish state. Only the stage moves:
-- the admins' edits are on the live row, and the tutor's note and change
-- request stay for the admins to read.
update public.tutor_managed_setup set stage = 'setup', updated_at = now() where stage <> 'setup';

-- The tutor's own setup state, now with the documents request. `stage` stays
-- for the previous app until 0087.
create or replace function public.get_my_managed_setup()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
           'stage', coalesce(s.stage, 'setup'),
           'sent_at', s.sent_at,
           'admin_message', s.admin_message,
           'change_note', s.change_note,
           'tutor_note', s.tutor_note,
           'docs_requested_at', s.docs_requested_at,
           'docs_request_message', s.docs_request_message,
           'docs_sent_at', s.docs_sent_at)
    from public.tutor_profiles t
    left join public.tutor_managed_setup s on s.tutor_id = t.id
   where t.id = auth.uid() and t.managed_at is not null;
$$;

-- 7. History ------------------------------------------------------------------------
-- The retired actions stay for the History rows that already have them.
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
  'managed_tutor_published', 'managed_documents_requested'
));

-- Grants ------------------------------------------------------------------------------
revoke all     on function public.admin_request_managed_documents(uuid, text)        from public, anon;
revoke all     on function public.notify_managed_documents_sent()                    from public, anon;
revoke all     on function public.admin_publish_managed_tutor(uuid, boolean, text)   from public, anon;
revoke all     on function public.finish_quick_join_details(text)                    from public, anon;
revoke all     on function public.get_my_managed_setup()                             from public, anon;

grant  execute on function public.admin_request_managed_documents(uuid, text)        to authenticated;
grant  execute on function public.notify_managed_documents_sent()                    to authenticated;
grant  execute on function public.admin_publish_managed_tutor(uuid, boolean, text)   to authenticated;
grant  execute on function public.finish_quick_join_details(text)                    to authenticated;
grant  execute on function public.get_my_managed_setup()                             to authenticated;

commit;
