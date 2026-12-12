-- ============================================================================
-- 0085_school_rematch: re-match typed high-school names to the school catalog.
-- ----------------------------------------------------------------------------
-- DATA ONLY, idempotent, safe to re-run. No schema, policy or RPC change.
--
-- A tutor's "<School> graduate" line and the profile's alumniOf (programmatic
-- SEO, Dec 2026) read the typed name, but the /browse School filter and any
-- per-school count read tutor_education.school_id. save_tutor_profile (0070)
-- resolves school_id only from a slug the SchoolCombobox picked, so a name
-- typed without picking from the list ("James Ruse AHS", or even an exact
-- "Sydney Grammar School" with a stray non-breaking space) stays unmatched.
-- 0026's backfill only did a trimmed, case-insensitive exact match.
--
-- This compares a normalised key instead: lower case, curly quotes and
-- non-breaking spaces folded, punctuation dropped, whitespace collapsed, a
-- leading "the" dropped, and common trailing abbreviations expanded (AHS, SHS,
-- BHS, GHS, HS). It only fills rows whose school_id is NULL, only high-school
-- rows, and only when the key matches exactly one catalog school. It never
-- adds a school to the catalog and never changes the typed `school` text.
-- ============================================================================

create or replace function pg_temp.school_key(p text)
returns text
language sql
immutable
as $$
  select btrim(
    regexp_replace(
    regexp_replace(
    regexp_replace(
    regexp_replace(
    regexp_replace(
    regexp_replace(
      regexp_replace(
        regexp_replace(
          lower(translate(coalesce(p, ''), E'’‘ ', E'\'\' ')),
          '[^a-z0-9 ]', '', 'g'),          -- drop punctuation ("Mac.Robertson", "King's")
        '\s+', ' ', 'g'),                  -- collapse whitespace
      '^\s*the ', ''),                     -- "The King's School" = "Kings School"
      ' ahs$', ' agricultural high school'),
      ' shs$', ' selective high school'),
      ' bhs$', ' boys high school'),
      ' ghs$', ' girls high school'),
      ' hs$',  ' high school')
  );
$$;

with catalog as (
  -- Keys that identify exactly one school; an ambiguous key matches nothing.
  select pg_temp.school_key(name) as key, min(id::text)::uuid as school_id
  from public.schools
  group by 1
  having count(*) = 1
),
matched as (
  update public.tutor_education te
  set school_id = c.school_id
  from catalog c
  where te.school_id is null
    and te.level = 'high_school'
    and nullif(btrim(te.school), '') is not null
    and pg_temp.school_key(te.school) = c.key
  returning te.id
)
select count(*) as rows_matched from matched;
