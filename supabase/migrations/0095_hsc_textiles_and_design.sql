-- 0095_hsc_textiles_and_design.sql
-- matchtutor — 0095: add Textiles and Design to the HSC subject catalog.
--
-- Appended after the existing HSC range (0030 ended at 34), so it takes
-- position 35. Not part of the General "Art" umbrella (lib/subjectFamilies.js),
-- which excludes technology subjects such as Design and Technology.
-- Data only, safe with the current app. Idempotent: safe to re-run.

insert into public.subjects (name, slug, exam_code, position) values
  ('Textiles and Design', 'hsc-textiles-and-design', 'HSC', 35)
on conflict (slug) do nothing;
