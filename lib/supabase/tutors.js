import { cache } from "react";
import { AVAILABILITY_HOURS, AVAILABILITY_DAYS, buildEmptyGrid } from "@/lib/availability";
import { rankTutors } from "@/lib/ranking";
import { AU_STATES, stateName } from "@/lib/states";
import { expandSubjectSlugs } from "@/lib/subjectFamilies";

// ============================================================================
// Tutor profile query helpers.
// ----------------------------------------------------------------------------
// Reads/writes the schema set up in supabase/migrations/0002_tutor_profile.sql
// and 0003_tutor_dashboard.sql.
//
// Pass in a Supabase client — use createSupabaseBrowserClient() from
// `lib/supabase/client.js` in client components, or createSupabaseServerClient()
// from `lib/supabase/server.js` in server components / route handlers.
// ============================================================================

/**
 * Fetch a full tutor profile (with all child rows joined) by tutor id.
 *
 * `id` is the uuid from `public.profiles.id` (same as `auth.users.id`).
 *
 * Returns the profile object on success, or `null` if it doesn't exist or
 * the user can't read it. Child arrays come back in `position` order.
 */
export async function getTutorProfile(supabase, id) {
  const { data, error } = await supabase
    .from("tutor_profiles")
    .select(
      `
        *,
        subjects:tutor_subjects (
          position,
          subject:subjects ( id, name, slug, exam_code )
        ),
        packages:tutor_packages   ( id, label, price, position ),
        experience:tutor_experience ( id, role, org, period, note, position ),
        education:tutor_education ( id, school, detail, level, position, listed_school:schools ( slug ) )
      `
    )
    .eq("id", id)
    .order("position", { foreignTable: "tutor_subjects",   ascending: true })
    .order("position", { foreignTable: "tutor_packages",   ascending: true })
    .order("position", { foreignTable: "tutor_experience", ascending: true })
    .order("position", { foreignTable: "tutor_education",  ascending: true })
    .single();

  if (error || !data) return null;

  return {
    ...data,
    subjects: (data.subjects ?? []).map((row) => row.subject).filter(Boolean),
  };
}

// ----------------------------------------------------------------------------
// Editor-shaped helpers (used by /settings).
// ----------------------------------------------------------------------------
//
// The settings editor's in-memory state uses camelCase keys that match the
// design's `INITIAL_TUTOR` shape (see app/settings/sections.js). These two
// helpers translate between that shape and the snake_case DB schema.

/**
 * Fetch a tutor profile in the shape the settings editor expects. Also joins
 * `profiles.full_name` since that lives on the parent `profiles` table.
 * Returns `null` if the tutor row doesn't exist.
 */
export async function getTutorProfileForEditor(supabase, id) {
  const profileRow = await getTutorProfile(supabase, id);
  if (!profileRow) return null;

  const { data: parent } = await supabase
    .from("profiles")
    .select("full_name")
    .eq("id", id)
    .single();

  const fullName = parent?.full_name ?? "";

  return {
    id: profileRow.id,
    slug: profileRow.slug ?? "",
    name: fullName,
    suburb: profileRow.suburb ?? "",
    city: profileRow.city ?? "",
    initial: profileRow.initials ?? (fullName?.[0]?.toUpperCase() ?? ""),
    avatarBg: profileRow.avatar_bg ?? "oklch(0.9 0.05 220)",
    bannerBg: profileRow.banner_bg ?? null,
    avatarImg: profileRow.avatar_url ?? null,
    bannerImg: profileRow.banner_url ?? null,
    // `verified` is derived from verification_status (0028 dropped the bool). The
    // status is the single source of truth; server-controlled (saveTutorProfile
    // never writes it), flipped to 'verified' only by the approve route.
    verified: profileRow.verification_status === "verified",
    // Request lifecycle ('none' | 'pending' | 'verified' | 'rejected') — drives
    // the RequestVerification card.
    verificationStatus: profileRow.verification_status ?? "none",
    // The "marks verified" seal (0083): 'none' | 'pending' | 'verified' |
    // 'declined'. Only an approved, non-company tutor can be anything but none.
    marksStatus: profileRow.marks_status ?? "none",
    marksVerified: hasMarksSeal(profileRow),
    partnerId: profileRow.partner_id ?? null,
    // Verified or admin-managed, non-company tutors edit through a reviewed
    // draft (0072, 0076): mirrors tutor_edits_gated() in SQL, which is the
    // authority.
    gated: (profileRow.verification_status === "verified" || !!profileRow.managed_at) && !profileRow.partner_id,
    // In managed setup (0076, 0081): set when the tutor consented through
    // Quick join, cleared by Verify tutor or an opt out. Admins edit the
    // hidden live profile; it is read-only for the tutor (no drafts) and
    // visibility is admin-only. The stage lives in tutor_managed_setup.
    managed: !!profileRow.managed_at,
    inviteMaterialsSubmitted: !!profileRow.invite_materials_submitted_at,
    adminEditedAt: profileRow.admin_edited_at ?? null,
    // The row's version: the admin editor sends it back with each save so a
    // stale page cannot overwrite a newer profile (0076).
    updatedAt: profileRow.updated_at ?? null,
    deliversInPerson: profileRow.delivers_in_person ?? true,
    deliversOnline: profileRow.delivers_online ?? true,
    responsiveText: profileRow.responsive ?? "Usually responds in <1 hr",
    languages: profileRow.languages ?? [],
    yearsTutoring: profileRow.years_tutoring ?? 0,
    yearMin: profileRow.year_min ?? 0,
    yearMax: profileRow.year_max ?? 12,
    credentials: (profileRow.credentials ?? []).filter((c) => c?.label),
    bio: profileRow.bio ?? "",
    bioLong: profileRow.bio_long ?? "",
    atar: profileRow.atar ? Number(profileRow.atar) : 0,
    rating: profileRow.rating ? Number(profileRow.rating) : null,
    reviews: profileRow.review_count ?? 0,
    rate: profileRow.rate ?? 0,
    packages: (profileRow.packages ?? []).map((p) => ({
      label: p.label ?? "",
      price: p.price ?? 0,
    })),
    experience: (profileRow.experience ?? []).map((e) => ({
      role: e.role ?? "",
      org: e.org ?? "",
      period: e.period ?? "",
      note: e.note ?? "",
    })),
    education: (profileRow.education ?? []).map((e) => ({
      school: e.school ?? "",
      // Slug of the matched listed school (null = free-text / custom). Only
      // high-school rows ever carry one; the SchoolCombobox works in slugs and
      // saveTutorProfile resolves it back to the school_id FK.
      schoolSlug: e.listed_school?.slug ?? null,
      detail: e.detail ?? "",
      level: e.level ?? "high_school",
    })),
    // Slug identity — the editor's SubjectPicker works in slugs (names are
    // ambiguous now that subjects are exam-scoped).
    subjects: (profileRow.subjects ?? []).map((s) => s.slug).filter(Boolean),
    serviceArea: profileRow.service_area ?? { suburb: profileRow.suburb ?? "", radiusKm: 5 },
    availability: profileRow.availability ?? buildEmptyAvailability(),
    visibility: profileRow.visibility ?? "public",
    onboarded: !!profileRow.onboarded,
  };
}

/**
 * Mark a tutor as having completed (or skipped) the /onboarding questionnaire,
 * so the first-login wizard never reappears. Goes through the
 * `mark_tutor_onboarded` RPC (0070), which targets auth.uid(): tutor writes are
 * RPC-only, so there is no direct table write to scope. `id` is kept for the
 * call sites' sake. Returns { ok, error }.
 */
export async function markOnboarded(supabase, id) {
  const { error } = await supabase.rpc("mark_tutor_onboarded");
  return { ok: !error, error };
}

/**
 * The caller's current verification_status ('none' | 'pending' | 'verified' |
 * 'rejected'), or null if it can't be read. Used after a documents save, whose
 * RPCs can withdraw a pending request without returning a flag (0072).
 */
export async function getMyVerificationStatus(supabase, id) {
  const { data, error } = await supabase
    .from("tutor_profiles")
    .select("verification_status")
    .eq("id", id)
    .maybeSingle();
  if (error || !data) return null;
  return data.verification_status ?? "none";
}

/**
 * Set the caller's profile visibility ("public" | "unlisted" | "hidden").
 * Persists immediately via `set_tutor_visibility` (0070), separately from the
 * section saves. Returns { ok, error }.
 */
export async function setTutorVisibility(supabase, visibility) {
  const { error } = await supabase.rpc("set_tutor_visibility", { p_visibility: visibility });
  return { ok: !error, error };
}

function buildEmptyAvailability() {
  return buildEmptyGrid();
}

// Drop blank rows and normalise an ATAR label to 2 decimals for consistent
// display. Exported because the COMPANY tutor save path
// (lib/supabase/companies.js) writes the same column through a different RPC,
// and a second copy of the rule would let "99.5" and "99.50" both exist
// depending on who typed it.
export function normaliseCredentials(credentials) {
  return (credentials ?? [])
    .filter((c) => c?.label)
    .map((c) =>
      c.icon === "atar" && Number.isFinite(Number(c.label))
        ? { ...c, label: Number(c.label).toFixed(2) }
        : c
    );
}

// The ATAR is a genuine `credentials` entry (icon="atar") — the single source of
// truth for both its value and its order, so tutors control which credential leads
// (0036). The scalar `atar` column is only a write-derived mirror for the /browse
// Minimum-ATAR filter. The save RPCs derive it server-side
// (_atar_from_credentials, 0070) with the same rule as this function, which is
// now only used to read the value back for display.
export function extractAtarFromCredentials(credentials) {
  const atarEntry = (credentials ?? []).find((c) => c?.icon === "atar" && c.label);
  if (!atarEntry) return null;
  const n = Number(atarEntry.label);
  return Number.isFinite(n) ? n : null;
}

/**
 * Persist a tutor profile from the owner editor or the onboarding wizard.
 *
 * One call to the `save_tutor_profile` RPC (0070), which in a single
 * transaction sets the display name (re-deriving the slug on a real rename),
 * updates the `tutor_profiles` scalars and replace-alls the four child tables.
 * Subject + school slugs are resolved server-side; unknown subject slugs come
 * back in `dropped_subjects` so the UI can warn. Tutor writes are RPC-only
 * (0071), so there is no direct table write here at all.
 *
 * A REAL change by a tutor whose verification request is pending withdraws
 * that request (0072: the admin would otherwise approve a profile they never
 * saw); `verificationWithdrawn` reports it so the editor can say so. A save
 * that changes nothing never withdraws.
 *
 * Returns { ok: true, droppedSubjects: string[], verificationWithdrawn: boolean }
 * on success, or { ok: false, error: <Error|string> } if the save fails.
 */
export async function saveTutorProfile(supabase, id, tutor) {
  try {
    // A real display name is required: it's the public profile heading and the
    // source of the /tutor/<slug> URL. The RPC enforces this too; checking here
    // gives the editor a friendly message without a round trip.
    const cleanName = (tutor.name ?? "").trim();
    if (!cleanName) throw new Error("Your full name is required.");

    const { data, error: saveErr } = await supabase.rpc("save_tutor_profile", {
      p_payload: { full_name: cleanName, ...buildSaveProfilePayload(tutor) },
    });
    if (saveErr) throw saveErr;

    const droppedSubjects = Array.isArray(data?.dropped_subjects) ? data.dropped_subjects : [];
    return { ok: true, droppedSubjects, verificationWithdrawn: data?.verification_withdrawn === true };
  } catch (error) {
    return { ok: false, error };
  }
}

/**
 * Build the jsonb payload for the save_tutor_profile RPC from the editor's
 * camelCase `tutor` object. Does the app-shape coercion the RPC doesn't:
 * normalises credentials, drops empty child rows, and maps camelCase keys to
 * the snake_case the RPC reads (the RPC derives the `atar` mirror itself). Row
 * `position` and subject/school slug resolution are handled inside the RPC.
 * Exported because a verified tutor's draft (lib/supabase/profileRevisions.js)
 * stores exactly this shape, so a draft and a live save can never disagree on
 * how a field is written.
 */
export function buildSaveProfilePayload(tutor) {
  // The ATAR stays IN the credentials jsonb (source of truth for value + order);
  // the scalar `atar` mirror is derived from the same array by the RPC (0036,
  // 0070).
  const credentials = normaliseCredentials(tutor.credentials);
  return {
    profile: {
      suburb: tutor.suburb || null,
      city: tutor.city || null,
      initials: tutor.initial || null,
      avatar_bg: tutor.avatarBg || null,
      banner_bg: tutor.bannerBg || null,
      avatar_url: tutor.avatarImg || null,
      banner_url: tutor.bannerImg || null,
      delivers_in_person: !!tutor.deliversInPerson,
      delivers_online: !!tutor.deliversOnline,
      responsive: tutor.responsiveText || null,
      languages: tutor.languages ?? [],
      years_tutoring: Number.isFinite(tutor.yearsTutoring) ? tutor.yearsTutoring : 0,
      year_min: Number.isFinite(tutor.yearMin) ? tutor.yearMin : 0,
      year_max: Number.isFinite(tutor.yearMax) ? tutor.yearMax : 12,
      // The RPC derives the `atar` mirror from these server-side (0070); the
      // client's copy is no longer sent.
      credentials,
      bio: tutor.bio || null,
      bio_long: tutor.bioLong || null,
      rate: Number.isFinite(tutor.rate) ? tutor.rate : 0,
      // The RPC derives service_lat/lng/radius_km from this jsonb (0008 denorm).
      service_area: tutor.serviceArea ?? null,
      availability: tutor.availability ?? [],
      visibility: tutor.visibility || "public",
    },
    packages: (tutor.packages ?? [])
      .filter((p) => p.label || p.price)
      .map((p) => ({
        label: p.label || "",
        price: Number.isFinite(p.price) ? p.price : 0,
      })),
    experience: (tutor.experience ?? [])
      .filter((e) => e.role || e.org || e.note)
      .map((e) => ({
        role: e.role || null,
        org: e.org || null,
        period: e.period || null,
        note: e.note || null,
      })),
    education: (tutor.education ?? [])
      .filter((e) => e.school || e.detail)
      .map((e) => ({
        school: e.school || null,
        // Only high-school rows carry a listed-school slug; the RPC resolves it
        // to school_id and clears it for University rows.
        school_slug: e.schoolSlug || null,
        detail: e.detail || null,
        level: e.level || "high_school",
      })),
    // Already in the tutor's chosen drag order; the RPC preserves it as position.
    subjects: (tutor.subjects ?? []).filter(Boolean),
  };
}

/**
 * The full exam-scoped subject catalog — feeds the SubjectPicker on /settings,
 * /browse and the home hero. Returns a flat array sorted by exam position then
 * subject position, so the UI can group it (see `groupByExam` in lib/subjects.js)
 * while keeping group order stable.
 *
 * Each row: { name, slug, exam, examName, position }.
 * `slug` is the canonical id (exam-prefixed, e.g. 'vce-biology'); `exam` is the
 * exam code (e.g. 'VCE', or 'TEST' for the admissions/aptitude tests group).
 */
export async function getSubjects(supabase) {
  const { data, error } = await supabase
    .from("subjects")
    .select("name, slug, position, exam:exams ( code, name, position )")
    .order("position", { ascending: true });
  if (error || !data) return [];
  return data
    .map((r) => ({
      name: r.name,
      slug: r.slug,
      position: r.position ?? 0,
      exam: r.exam?.code ?? null,
      examName: r.exam?.name ?? r.exam?.code ?? "",
      examPosition: r.exam?.position ?? 0,
    }))
    .sort((a, b) =>
      a.examPosition - b.examPosition || a.position - b.position
    );
}

/**
 * The seeded school catalog — feeds the /browse School filter and the
 * SchoolCombobox in the education editor. Flat, ordered by `position` (HSC rank).
 * Each row: { name, slug }. `slug` is the canonical id (matches the `?school=`
 * URL contract on /browse).
 */
export async function getSchools(supabase) {
  const { data, error } = await supabase
    .from("schools")
    .select("name, slug, position")
    .order("position", { ascending: true });
  if (error || !data) return [];
  return data.map((r) => ({ name: r.name, slug: r.slug }));
}

// ============================================================================
// Public browse helpers.
// ----------------------------------------------------------------------------
// All of these return tutor data in the camelCase shape the UI components
// (TutorRow, /browse, /tutor/[slug]) consume. The mapping happens in
// `tutorRowToCard` below.
// ============================================================================

const BROWSE_SELECT = `
  id,
  slug,
  city,
  suburb,
  avatar_bg,
  banner_bg,
  avatar_url,
  banner_url,
  initials,
  verification_status,
  marks_status,
  bio,
  bio_long,
  atar,
  rating,
  review_count,
  rate,
  credentials,
  languages,
  year_min,
  year_max,
  service_area,
  availability,
  partner_id,
  profile:profiles!inner ( full_name ),
  company:partners ( slug, name ),
  education:tutor_education ( school, level, position ),
  packages:tutor_packages ( price ),
  experience:tutor_experience ( role ),
  subjects:tutor_subjects ( position, subject:subjects ( name, slug, exam_code ) )
`;

// getTutorsForBrowse step 1: just what ranks a verified-only list (tier,
// verified, has-a-photo, id for the seeded tie-break). The profiles inner join
// is there for the disabled-account filter, not for the name.
const BROWSE_RANK_SELECT = `
  id,
  avatar_url,
  verification_status,
  marks_status,
  partner_id,
  profile:profiles!inner ( id )
`;

// Rows per ranking request: PostgREST's default max-rows, so a full chunk
// means there may be more.
const RANK_CHUNK = 1000;

// getTutorsForBrowse step 2: what TutorRow and the /tutors JSON-LD render for
// the tutors on one page. BROWSE_SELECT minus the columns only the
// completeness ranking reads (languages, year range, service area,
// availability, packages, experience). getFeaturedTutors keeps BROWSE_SELECT,
// because it ranks unverified tutors on completeness.
const BROWSE_CARD_SELECT = `
  id,
  slug,
  city,
  suburb,
  avatar_bg,
  banner_bg,
  avatar_url,
  banner_url,
  initials,
  verification_status,
  marks_status,
  bio,
  bio_long,
  atar,
  rating,
  review_count,
  rate,
  credentials,
  partner_id,
  profile:profiles!inner ( full_name ),
  company:partners ( slug, name ),
  education:tutor_education ( school, level, position ),
  subjects:tutor_subjects ( position, subject:subjects ( name, slug, exam_code ) )
`;

function deriveInitials(name) {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0][0].toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// The one JS definition of "holds the marks verified seal" (0083). The CHECK
// tutor_profiles_marks_needs_approval already guarantees the first two terms;
// they are repeated so a row read mid-migration can never show a seal early.
function hasMarksSeal(row) {
  return row.partner_id == null && row.verification_status === "verified" && row.marks_status === "verified";
}

function tutorRowToCard(row) {
  const name = row.profile?.full_name ?? "";
  // Surface one high school + one university (in tutor-chosen order) so the card
  // can stack them, high school on top. Default any untyped row to high school.
  const sortedEdu = (row.education ?? [])
    .slice()
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const highSchool = sortedEdu.find((e) => (e.level ?? "high_school") === "high_school")?.school ?? "";
  const university = sortedEdu.find((e) => e.level === "university")?.school ?? "";
  return {
    id: row.id,
    slug: row.slug,
    name,
    city: row.city ?? "",
    suburb: row.suburb ?? "",
    avatarBg: row.avatar_bg ?? "oklch(0.9 0.05 220)",
    bannerBg: row.banner_bg ?? null,
    avatarImg: row.avatar_url ?? null,
    bannerImg: row.banner_url ?? null,
    initial: row.initials || deriveInitials(name),
    // A company's tutor (0065). The card renders this chip in place of the
    // verified rosette, and `verified` below is forced true so the default
    // verified-only browse filter doesn't hide them: only invited companies exist,
    // so every company tutor on the site belongs to one we chose to list.
    company: row.company ? { slug: row.company.slug, name: row.company.name } : null,
    verified: row.partner_id != null || row.verification_status === "verified",
    // The "marks verified" seal (0083), shown in place of the tick. Never forced for
    // a company tutor: the seal is earned by an individual.
    marksVerified: hasMarksSeal(row),
    bio: row.bio ?? "",
    bioLong: row.bio_long ?? "",
    subjects: (row.subjects ?? [])
      .map((r) => r.subject && {
        name: r.subject.name,
        slug: r.subject.slug,
        exam: r.subject.exam_code,
      })
      .filter(Boolean),
    atar: row.atar != null ? Number(row.atar) : 0,
    rating: row.rating != null ? Number(row.rating) : null,
    reviews: row.review_count ?? 0,
    rate: row.rate ?? 0,
    // A company tutor has no hourly rate (0069): the company prices by package
    // only, so the card drops its per-hour tile. Separate from `company` because
    // the company page's own mapper leaves that unset (see CompanyCards.jsx).
    isCompanyTutor: row.partner_id != null,
    highSchool,
    university,
    credentials: (row.credentials ?? []).filter((c) => c?.label),
    // Normalized, editor-shaped snapshot of the fields the ranking algorithm
    // scores (see lib/ranking.js). Pure field-mapping — no scoring lives here.
    completion: rowToCompletion(row, name),
  };
}

/**
 * Reshape a browse/featured DB row into the editor-shaped object the ranking
 * criteria (lib/ranking.js) and the /settings completion meter both read from.
 * Mirrors the keys `calcCompletion` expects so one definition of "complete"
 * drives both the meter and the ordering.
 */
function rowToCompletion(row, name) {
  return {
    avatarImg: row.avatar_url ?? null,
    bannerImg: row.banner_url ?? null,
    // Drives the verified ranking boost in rankingScore() (lib/ranking.js).
    // Company tutors ride along for the same reason they pass the verified
    // filter: an invited company is the endorsement. Within the verified block
    // they still sort on avatarBoost and the seeded tie-break, so they
    // interleave with verified tutors rather than displacing them.
    verified: row.partner_id != null || row.verification_status === "verified",
    // The top ranking block (0083): seal holders, plus company tutors, who can
    // never hold the seal but rank alongside those who do (by decision).
    topTier: row.partner_id != null || hasMarksSeal(row),
    name,
    bio: row.bio ?? "",
    suburb: row.suburb ?? "",
    city: row.city ?? "",
    languages: row.languages ?? [],
    // Bridge the ATAR column in exactly as the editor does, so the "Credentials"
    // check counts it the same way.
    credentials: (row.credentials ?? []).filter((c) => c?.label),
    bioLong: row.bio_long ?? "",
    subjects: row.subjects ?? [],
    yearMin: row.year_min,
    yearMax: row.year_max,
    rate: row.rate ?? 0,
    packages: row.packages ?? [],
    // Lets the "Rate set" criterion pass for a company tutor, whose rate 0069
    // cleared to NULL: pricing is the company's, so it must not cost them rank.
    isCompanyTutor: row.partner_id != null,
    experience: row.experience ?? [],
    education: row.education ?? [],
    availability: row.availability ?? null,
    serviceArea: row.service_area ?? null,
  };
}

/**
 * Paginated browse query. Returns `{ tutors, total }`.
 *
 * params: {
 *   q?:            text search across name / tagline / city / suburb
 *   name?:         string    filter on the tutor's full_name only
 *   subjectSlugs?: string[]  filter to tutors with ANY of these subject slugs.
 *                            A GENERAL umbrella slug ('general-english') also
 *                            matches its whole cross-exam family — see
 *                            `lib/subjectFamilies.js`
 *   states?:       string[]  AU state codes ('NSW', …) — keep tutors BASED in
 *                            ANY of them (matched against `city`, which stores
 *                            the state code; online tutors are NOT OR-ed in)
 *   lat?, lng?:    number    location point — keep tutors whose travel radius
 *                            covers it (in-person proximity; online OR-ed in
 *                            only when both modes are selected)
 *   atarMin?:      number    minimum ATAR
 *   rateMax?:      number    maximum hourly rate
 *   yearLevels?:   number[]  K=0…Year 12=12 — keep tutors whose [year_min,
 *                            year_max] range covers ANY of these (multi-select)
 *   modes?:        string[]  any of 'online' | 'inperson' (multi-select)
 *   verifiedOnly?: boolean   keep only admin-verified tutors (default true)
 *   sealOnly?:     boolean   keep only "marks verified" seal holders and
 *                            company tutors (default false)
 *   ids?:          string[]  restrict to these tutor ids (intersected with
 *                            every other filter; empty ⇒ no results). Used by
 *                            the /tutors city pages, whose membership is
 *                            computed in JS (lib/seo/landing.js).
 *   sort?:         'relevance' | 'rating' | 'rate-asc' | 'newest'
 *   page?:         1-indexed page number
 *   pageSize?:     default 24
 * }
 *
 * Only rows with `visibility = 'public'` are returned.
 */
export async function getTutorsForBrowse(supabase, params = {}) {
  const {
    q,
    name,
    subjectSlugs = [],
    schoolSlugs = [],
    states = [],
    lat,
    lng,
    atarMin,
    rateMax,
    yearLevels = [],
    modes = [],
    verifiedOnly = true,
    sealOnly = false,
    // When the "Saved" filter is active, the caller resolves the signed-in
    // student's saved tutor ids and passes them here. `null`/`undefined` = the
    // filter is off; an array (even empty) = on, and the results are restricted
    // to it (empty ⇒ no results).
    savedIds = null,
    ids = null,
    page = 1,
    pageSize = 24,
    seed,
  } = params;

  const onlineSelected = modes.includes("online");
  const inpersonSelected = modes.includes("inperson");
  // Online tutors serve everywhere, so when ONLY online is selected a location
  // is irrelevant and the geo filter is skipped entirely.
  const onlineOnly = onlineSelected && !inpersonSelected;

  // Both subject and location filters resolve to a set of tutor ids first, then
  // get applied with a single `.in("id", ...)`. Two round-trips is fine at our
  // scale and keeps the main query (with its exact count + pagination) simple.
  // `filteredIds === null` means "no id-based filter active".
  let filteredIds = null;

  // 1. Subject filter — tutors with ANY of the requested subjects. The slugs
  //    are widened first so a GENERAL umbrella pick ("English") matches every
  //    exam's English course; exam-specific slugs pass through unchanged. The
  //    widening is query-side only — the URL and the filter chip keep the one
  //    slug the user actually picked.
  if (subjectSlugs.length > 0) {
    const { data: subjectRows, error: sErr } = await supabase
      .from("subjects")
      .select("id")
      .in("slug", expandSubjectSlugs(subjectSlugs));
    if (sErr) return { tutors: [], total: 0 };

    const subjectIds = (subjectRows ?? []).map((r) => r.id);
    if (subjectIds.length === 0) return { tutors: [], total: 0 };

    const { data: links, error: lErr } = await supabase
      .from("tutor_subjects")
      .select("tutor_id")
      .in("subject_id", subjectIds);
    if (lErr) return { tutors: [], total: 0 };

    const subjectFilteredIds = Array.from(new Set((links ?? []).map((r) => r.tutor_id)));
    if (subjectFilteredIds.length === 0) return { tutors: [], total: 0 };
    filteredIds = subjectFilteredIds;
  }

  // 1b. School filter — tutors whose (high-school) education references ANY of
  //     the requested schools. Same slug → id → tutor ids resolution as subjects;
  //     school_id is only ever set on high-school rows, so this is implicitly
  //     scoped to high schools.
  if (schoolSlugs.length > 0) {
    const { data: schoolRows, error: scErr } = await supabase
      .from("schools")
      .select("id")
      .in("slug", schoolSlugs);
    if (scErr) return { tutors: [], total: 0 };

    const schoolIds = (schoolRows ?? []).map((r) => r.id);
    if (schoolIds.length === 0) return { tutors: [], total: 0 };

    const { data: links, error: lErr } = await supabase
      .from("tutor_education")
      .select("tutor_id")
      .in("school_id", schoolIds);
    if (lErr) return { tutors: [], total: 0 };

    const schoolFilteredIds = Array.from(new Set((links ?? []).map((r) => r.tutor_id)));
    if (schoolFilteredIds.length === 0) return { tutors: [], total: 0 };

    if (filteredIds) {
      const schoolSet = new Set(schoolFilteredIds);
      filteredIds = filteredIds.filter((id) => schoolSet.has(id));
      if (filteredIds.length === 0) return { tutors: [], total: 0 };
    } else {
      filteredIds = schoolFilteredIds;
    }
  }

  // 2. Location filter — tutors whose in-person travel radius covers the point.
  //    Picking a location means physical proximity, so online tutors are NOT
  //    pulled in here (online serves everywhere — that's the 'Online' mode
  //    toggle's job). When the student explicitly asks for online, location is
  //    irrelevant, so we skip the geo filter entirely.
  if (Number.isFinite(lat) && Number.isFinite(lng) && !onlineOnly) {
    // When both modes are selected we OR-in online tutors (they serve the point
    // remotely); otherwise (in-person selected, or no mode preference) location
    // means in-person proximity only.
    const { data: nearRows, error: nErr } = await supabase.rpc(
      "tutors_within_service_radius",
      { p_lat: lat, p_lng: lng, p_include_online: onlineSelected },
    );
    if (nErr) return { tutors: [], total: 0 };

    const nearIds = (nearRows ?? []).map((r) => r.tutor_id);
    if (nearIds.length === 0) return { tutors: [], total: 0 };

    // Intersect with the subject set if one is already active.
    if (filteredIds) {
      const nearSet = new Set(nearIds);
      filteredIds = filteredIds.filter((id) => nearSet.has(id));
      if (filteredIds.length === 0) return { tutors: [], total: 0 };
    } else {
      filteredIds = nearIds;
    }
  }

  // 3. Name filter — full_name lives on the joined `profiles` table, which
  //    PostgREST can't filter inside a top-level `.or`, so we resolve matching
  //    tutor ids here and intersect (same pattern as subject/location above).
  if (name) {
    const { data: nameRows, error: nmErr } = await supabase
      .from("profiles")
      .select("id")
      .eq("role", "tutor")
      .ilike("full_name", `%${name}%`);
    if (nmErr) return { tutors: [], total: 0 };

    const nameIds = (nameRows ?? []).map((r) => r.id);
    if (nameIds.length === 0) return { tutors: [], total: 0 };

    if (filteredIds) {
      const nameSet = new Set(nameIds);
      filteredIds = filteredIds.filter((id) => nameSet.has(id));
      if (filteredIds.length === 0) return { tutors: [], total: 0 };
    } else {
      filteredIds = nameIds;
    }
  }

  // 4. Saved filter — the caller passes the student's saved tutor ids. Same
  //    intersect-into-filteredIds pattern; an empty list means "saved only" is
  //    on but nothing is saved, so no tutor can match.
  if (savedIds != null) {
    if (savedIds.length === 0) return { tutors: [], total: 0 };
    if (filteredIds) {
      const savedSet = new Set(savedIds);
      filteredIds = filteredIds.filter((id) => savedSet.has(id));
      if (filteredIds.length === 0) return { tutors: [], total: 0 };
    } else {
      filteredIds = savedIds;
    }
  }

  // 5. Explicit id restriction, same intersect pattern as the saved filter.
  if (ids != null) {
    if (ids.length === 0) return { tutors: [], total: 0 };
    if (filteredIds) {
      const idSet = new Set(ids);
      filteredIds = filteredIds.filter((id) => idSet.has(id));
      if (filteredIds.length === 0) return { tutors: [], total: 0 };
    } else {
      filteredIds = ids;
    }
  }

  // The free-text `q` search spans the tutor's name too, but full_name lives on
  // the joined `profiles` table (un-filterable inside a top-level `.or`). So we
  // resolve the name-matching ids up front and OR them into the q filter below
  // via an `id.in.(...)` term, alongside the tutor_profiles text columns.
  let qNameIds = [];
  if (q) {
    const { data: qNameRows } = await supabase
      .from("profiles")
      .select("id")
      .eq("role", "tutor")
      .ilike("full_name", `%${q}%`);
    qNameIds = (qNameRows ?? []).map((r) => r.id);
  }

  // Every filter below, applied to a fresh query with the given select. A
  // builder can only be awaited once, so the ranking pass (which pages past
  // PostgREST's 1000-row cap) builds a new one per chunk.
  const buildQuery = (select) => {
    let query = supabase
      .from("tutor_profiles")
      .select(select)
      .eq("visibility", "public")
      // Only list tutors who've confirmed their email (see 0007 migration —
      // email_confirmed_at mirrors auth.users). Unconfirmed signups stay hidden.
      .not("email_confirmed_at", "is", null)
      // Hide disabled accounts (0052). The inner join means a disabled profile
      // drops the tutor from results entirely.
      .eq("profile.status", "enabled");

    if (filteredIds) {
      query = query.in("id", filteredIds);
    }

    if (q) {
      const like = `%${q}%`;
      // bio/city/suburb live on tutor_profiles; name matches are folded in
      // as an `id.in.(...)` term from the profiles lookup above.
      const terms = [`bio.ilike.${like}`, `city.ilike.${like}`, `suburb.ilike.${like}`];
      if (qNameIds.length > 0) terms.push(`id.in.(${qNameIds.join(",")})`);
      query = query.or(terms.join(","));
    }

    if (Number.isFinite(atarMin)) query = query.gte("atar", atarMin);
    // Company tutors have no hourly rate (0069), so they always pass the rate
    // filter rather than being compared on a number nobody is shown. A separate
    // .or() param ANDs with the q / verified-only ones in PostgREST.
    if (Number.isFinite(rateMax)) query = query.or(`rate.lte.${rateMax},partner_id.not.is.null`);

    // State = where the tutor is BASED, so it's a plain equality filter (an
    // online-only VIC tutor does not show under NSW). No id-resolution step is
    // needed: `city` is a column on tutor_profiles, holding the state code
    // written by the suburb picker (components/profile-edit/sections.js). Older
    // rows can hold the unabbreviated name instead, so match both forms — still
    // an exact `in`, so the 0004 (city) index stays usable. A tutor who never
    // picked a base suburb has a blank `city` and matches no state.
    if (Array.isArray(states) && states.length > 0) {
      query = query.in("city", states.flatMap((c) => [c, stateName(c)]));
    }

    // Verified-only is the browse experience. Since 0083 /browse has no opt-out:
    // an unapproved tutor is never listed there.
    // A company's tutors count as verified (0065): companies are invite-only, so
    // every one of them belongs to a company we chose to list. This has to be in
    // the SQL, not just tutorRowToCard — the filter runs first, and without the
    // OR the default verified-only browse would hide every company tutor and
    // quietly defeat the feature.
    if (verifiedOnly) {
      query = query.or("verification_status.eq.verified,partner_id.not.is.null");
    }
    // The "Marks verified only" switch (0083). Company tutors pass it for the
    // same reason they pass the filter above, and the two .or() params AND.
    if (sealOnly) {
      query = query.or("marks_status.eq.verified,partner_id.not.is.null");
    }

    // Year level is multi-select: a tutor matches if their [year_min, year_max]
    // range covers ANY of the requested years. Each selected year becomes an
    // and(...) group; PostgREST ORs the groups (and ANDs this `.or()` with the
    // other top-level filters above).
    if (Array.isArray(yearLevels) && yearLevels.length > 0) {
      const terms = yearLevels
        .filter((y) => Number.isFinite(y))
        .map((y) => `and(year_min.lte.${y},year_max.gte.${y})`);
      if (terms.length > 0) query = query.or(terms.join(","));
    }

    // Mode is multi-select: online, in-person, both, or none.
    if (onlineSelected && inpersonSelected) {
      query = query.or("delivers_online.eq.true,delivers_in_person.eq.true");
    } else if (onlineSelected) {
      query = query.eq("delivers_online", true);
    } else if (inpersonSelected) {
      query = query.eq("delivers_in_person", true);
    }

    return query;
  };

  // Two steps, so the page never downloads tutors it is not going to show.
  //
  // Step 1 ranks every match on a SLIM row. The order comes from
  // lib/ranking.js as before, and for a verified-only list (every caller:
  // /browse and the /tutors pages) it reads only the tier, verified and
  // has-a-photo fields plus the id for the seeded tie-break, which is all
  // BROWSE_RANK_SELECT carries. A list that admits unverified tutors is ranked
  // on profile completeness, so it falls back to the full BROWSE_SELECT.
  // Chunked by `.range()` in id order, so a match set past PostgREST's
  // 1000-row cap is ranked whole instead of silently truncated.
  const rankSelect = verifiedOnly ? BROWSE_RANK_SELECT : BROWSE_SELECT;
  const rankRows = [];
  for (let from = 0; ; from += RANK_CHUNK) {
    const { data, error } = await buildQuery(rankSelect)
      .order("id", { ascending: true })
      .range(from, from + RANK_CHUNK - 1);
    if (error || !data) return { tutors: [], total: 0 };
    rankRows.push(...data);
    if (data.length < RANK_CHUNK) break;
  }

  // Seeded ordering so the same browse session ranks identically across pages
  // (the seed is the `browse_seed` cookie, minted in middleware.js).
  const ranked = rankTutors(
    rankRows.map((row) => ({ id: row.id, completion: rowToCompletion(row, row.profile?.full_name ?? "") })),
    seed,
  );
  const start = (page - 1) * pageSize;
  const pageEntries = ranked.slice(start, start + pageSize);
  if (pageEntries.length === 0) return { tutors: [], total: ranked.length };

  // Step 2 fetches the full card row for this page only, re-checking the public
  // predicates in case a tutor changed between the two calls (they then drop
  // out of this page rather than render). `IN` returns rows in any order, so
  // they are put back in ranked order, and each card keeps the completion
  // snapshot it was ranked on (BROWSE_CARD_SELECT lacks the completeness-only
  // columns, so recomputing it here would be wrong).
  const pageIds = pageEntries.map((entry) => entry.id);
  const { data: cardRows, error: cardErr } = await supabase
    .from("tutor_profiles")
    .select(BROWSE_CARD_SELECT)
    .in("id", pageIds)
    .eq("visibility", "public")
    .not("email_confirmed_at", "is", null)
    .eq("profile.status", "enabled")
    // Surface each tutor's subjects in their custom order (see 0014).
    .order("position", { foreignTable: "tutor_subjects", ascending: true });
  if (cardErr || !cardRows) return { tutors: [], total: 0 };

  const rowById = new Map(cardRows.map((row) => [row.id, row]));
  const tutors = pageEntries
    .filter((entry) => rowById.has(entry.id))
    .map((entry) => ({ ...tutorRowToCard(rowById.get(entry.id)), completion: entry.completion }));
  return { tutors, total: ranked.length };
}

/**
 * Top-N tutors for the home page's featured marquee and for the "Similar
 * tutors" sidebar on the detail page. `excludeId` lets the detail page skip the
 * tutor whose profile is currently open.
 *
 * `verifiedOnly` narrows to verified tutors in the QUERY rather than leaving the
 * caller to filter afterwards. That distinction matters: filtering a
 * rating-ordered top-N after the fact samples only the verified tutors that
 * happen to sit inside that N, which is both a much smaller pool than the site
 * has and biased toward high ratings.
 */
export async function getFeaturedTutors(supabase, limit = 9, excludeId = null, { verifiedOnly = false } = {}) {
  let query = supabase
    .from("tutor_profiles")
    .select(BROWSE_SELECT)
    .eq("visibility", "public")
    .not("email_confirmed_at", "is", null) // confirmed emails only — see 0007
    .eq("profile.status", "enabled"); // hide disabled accounts — see 0052

  if (verifiedOnly) query = query.eq("verification_status", "verified"); // 0028: status is the sole source of truth

  query = query
    .order("rating", { ascending: false, nullsFirst: false })
    .order("review_count", { ascending: false })
    .order("position", { foreignTable: "tutor_subjects", ascending: true }) // custom subject order — see 0014
    .limit(limit + (excludeId ? 1 : 0));

  const { data, error } = await query;
  if (error || !data) return [];

  const mapped = data.map(tutorRowToCard);
  return excludeId
    ? mapped.filter((t) => t.id !== excludeId).slice(0, limit)
    : mapped.slice(0, limit);
}

/**
 * Fetch a single tutor by slug for the public profile page. Returns the
 * camelCase shape the page consumes (mapped from snake_case DB columns),
 * or `null` if no such slug exists / the row failed to load.
 *
 * Memoised per request so `generateMetadata` and the page body share one query
 * instead of fetching the same profile twice. React `cache()` keys on every
 * argument, and the two call sites each build their own Supabase client, so
 * caching this function directly would never hit. Instead `cache()` hands out
 * one Map per request, keyed by slug alone. That is safe because the query only
 * ever returns a PUBLIC row, which reads the same whichever client asks.
 */
const slugMemo = cache(() => new Map());

export function getTutorBySlug(supabase, slug) {
  const memo = slugMemo();
  if (!memo.has(slug)) memo.set(slug, fetchTutorBySlug(supabase, slug));
  return memo.get(slug);
}

async function fetchTutorBySlug(supabase, slug) {
  if (!slug) return null;

  const { data, error } = await supabase
    .from("tutor_profiles")
    .select(
      `
        *,
        profile:profiles!inner ( full_name ),
        company:partners ( id, slug, name, website_url, logo_url ),
        subjects:tutor_subjects (
          position,
          subject:subjects ( id, name, slug, exam_code )
        ),
        packages:tutor_packages   ( id, label, price, position ),
        experience:tutor_experience ( id, role, org, period, note, position ),
        education:tutor_education ( id, school, detail, level, position )
      `,
    )
    .eq("slug", slug)
    .eq("visibility", "public")
    .not("email_confirmed_at", "is", null) // confirmed emails only — see 0007
    .eq("profile.status", "enabled") // hide disabled accounts — see 0052
    .order("position", { foreignTable: "tutor_subjects",   ascending: true })
    .order("position", { foreignTable: "tutor_packages",   ascending: true })
    .order("position", { foreignTable: "tutor_experience", ascending: true })
    .order("position", { foreignTable: "tutor_education",  ascending: true })
    .single();

  if (error || !data) return null;

  return tutorRowToDetail(data);
}

/**
 * Total number of publicly listed tutors (same predicates as the browse and
 * featured queries: visibility = public AND email confirmed). Used by the
 * landing page's "Browse all N tutors" link to show a live count.
 */
export async function getPublicTutorCount(supabase) {
  const { count, error } = await supabase
    .from("tutor_profiles")
    .select("id, profile:profiles!inner(id)", { count: "exact", head: true })
    .eq("visibility", "public")
    .not("email_confirmed_at", "is", null)
    .eq("profile.status", "enabled"); // hide disabled accounts — see 0052
  if (error) return 0;
  return count ?? 0;
}

/**
 * Number of publicly listed tutors that are admin-verified (same public
 * predicates plus verified = true). Used by the landing page's "Browse all N
 * verified tutors" link.
 */
export async function getVerifiedTutorCount(supabase) {
  const { count, error } = await supabase
    .from("tutor_profiles")
    .select("id, profile:profiles!inner(id)", { count: "exact", head: true })
    .eq("visibility", "public")
    .eq("verification_status", "verified")
    .not("email_confirmed_at", "is", null)
    .eq("profile.status", "enabled"); // hide disabled accounts — see 0052
  if (error) return 0;
  return count ?? 0;
}

// Columns the machine-facing surfaces need to describe a tutor in one line.
// Deliberately narrower than BROWSE_SELECT: no images, availability or
// completion fields, since nothing here ranks or renders a card.
const INDEXABLE_SELECT = `
  id,
  slug,
  updated_at,
  city,
  suburb,
  bio,
  credentials,
  rate,
  rating,
  review_count,
  partner_id,
  service_lat,
  service_lng,
  delivers_in_person,
  delivers_online,
  profile:profiles!inner ( full_name ),
  company:partners ( slug, name ),
  subjects:tutor_subjects ( position, subject:subjects ( name, slug, exam_code ) )
`;

// PostgREST caps a response at 1000 rows by default; page well under it.
const INDEXABLE_PAGE = 500;

// `city` holds the state code, but older rows may hold the full state name
// (the browse state filter matches both for the same reason). Normalise to the
// code so callers can group without repeating that rule.
function toStateCode(city) {
  if (!city) return null;
  return AU_STATES.find((s) => s.slug === city || s.name === city)?.slug ?? null;
}

/**
 * Every tutor we put in front of crawlers and AI agents: the single definition
 * shared by the sitemap, llms-full.txt and the /tutors landing-page index, so
 * those surfaces can never disagree about who is listed.
 *
 * "Indexable" = the three public predicates every public read uses (public,
 * email confirmed, enabled account) AND verified-or-company, which is /browse's
 * default rule (see the comment on the verifiedOnly filter in
 * getTutorsForBrowse). Rows without a slug are skipped, since they have no URL,
 * and so are company tutors whose company is not publicly visible.
 *
 * Pages through the full set with `.range()` and orders by id so paging is
 * stable. Returns [] on error rather than a partial list: a sitemap missing
 * half its tutors is worse than one regenerated an hour later.
 */
export async function listIndexableTutors(supabase) {
  const rows = [];
  for (let from = 0; ; from += INDEXABLE_PAGE) {
    const { data, error } = await supabase
      .from("tutor_profiles")
      .select(INDEXABLE_SELECT)
      .eq("visibility", "public")
      .not("email_confirmed_at", "is", null) // confirmed emails only, see 0007
      .eq("profile.status", "enabled") // hide disabled accounts, see 0052
      .or("verification_status.eq.verified,partner_id.not.is.null")
      .not("slug", "is", null)
      .order("id", { ascending: true })
      .order("position", { foreignTable: "tutor_subjects", ascending: true })
      .range(from, from + INDEXABLE_PAGE - 1);
    if (error) return [];
    rows.push(...(data ?? []));
    if (!data || data.length < INDEXABLE_PAGE) break;
  }
  // A company tutor is only indexable while its company is publicly visible.
  // The `company:partners` embed is a LEFT join under RLS, so a hidden company
  // comes back null even when the tutor row itself still says `public` (seen in
  // practice: 0065's visibility cascade had not reached one such tutor). Never
  // advertise a tutor whose company page would 404.
  return rows
    .filter((row) => row.partner_id == null || row.company != null)
    .map(indexableRowToSummary);
}

function indexableRowToSummary(row) {
  const isCompanyTutor = row.partner_id != null;
  return {
    id: row.id,
    slug: row.slug,
    name: row.profile?.full_name ?? "",
    updatedAt: row.updated_at ?? null,
    state: toStateCode(row.city),
    suburb: row.suburb ?? "",
    // Saved service location (0008), null when the tutor never set a suburb.
    // lib/seo/landing.js uses it to place a tutor in a city.
    lat: row.service_lat != null ? Number(row.service_lat) : null,
    lng: row.service_lng != null ? Number(row.service_lng) : null,
    online: row.delivers_online === true,
    tagline: row.bio ?? "",
    atar: extractAtarFromCredentials(row.credentials),
    subjects: (row.subjects ?? [])
      .map((r) => r.subject && {
        name: r.subject.name,
        slug: r.subject.slug,
        exam: r.subject.exam_code,
      })
      .filter(Boolean),
    // Company tutors have no hourly rate (0069), so never report one for them.
    rate: !isCompanyTutor && row.rate ? Number(row.rate) : null,
    rating: row.rating != null ? Number(row.rating) : null,
    reviews: row.review_count ?? 0,
    isCompanyTutor,
    company: row.company ? { slug: row.company.slug, name: row.company.name } : null,
  };
}

function normalizeAvailability(raw) {
  if (!raw) return null;
  if (Array.isArray(raw)) {
    // 2D grid; pair with the canonical labels the settings editor uses
    // (lib/availability.js) so the rows line up with what the tutor set.
    return {
      hours: AVAILABILITY_HOURS.slice(0, raw.length),
      days:  AVAILABILITY_DAYS.slice(0, raw[0]?.length ?? 7),
      grid:  raw,
    };
  }
  if (raw.grid && raw.hours && raw.days) return raw;
  return null;
}

function tutorRowToDetail(row) {
  const name = row.profile?.full_name ?? "";
  return {
    id: row.id,
    slug: row.slug,
    name,
    avatarBg: row.avatar_bg ?? "oklch(0.9 0.05 220)",
    bannerBg: row.banner_bg ?? null,
    avatarImg: row.avatar_url ?? null,
    bannerImg: row.banner_url ?? null,
    initial: row.initials || deriveInitials(name),
    verified: row.verification_status === "verified",
    marksVerified: hasMarksSeal(row),
    // The company this tutor belongs to, or null for an ordinary independent
    // tutor (0065). Non-null changes three things on the profile page: the
    // company chip replaces the verified tick, the company's rate card replaces
    // the tutor's own, and Enquire replaces Message. An embedded LEFT join, so
    // an independent tutor is entirely unaffected.
    company: row.company
      ? {
          id: row.company.id,
          slug: row.company.slug,
          name: row.company.name,
          websiteUrl: row.company.website_url ?? null,
          logoImg: row.company.logo_url ?? null,
        }
      : null,
    deliversInPerson: row.delivers_in_person ?? true,
    deliversOnline: row.delivers_online ?? true,
    responsive: row.responsive ?? "",
    suburb: row.suburb ?? "",
    city: row.city ?? "",
    rating: row.rating != null ? Number(row.rating) : null,
    reviews: row.review_count ?? 0,
    yearsTutoring: row.years_tutoring ?? null,
    yearMin: row.year_min ?? 0,
    yearMax: row.year_max ?? 12,
    languages: Array.isArray(row.languages) ? row.languages : [],
    bio: row.bio ?? "",
    bioLong: row.bio_long ?? "",
    atar: row.atar != null ? Number(row.atar) : 0,
    rate: row.rate ?? 0,
    credentials: (row.credentials ?? []).filter((c) => c?.label),
    subjects: (row.subjects ?? [])
      .map((s) => {
        const sub = s?.subject ?? s;
        return sub?.name && { name: sub.name, slug: sub.slug, exam: sub.exam_code };
      })
      .filter(Boolean),
    packages: (row.packages ?? []).map((p) => ({
      label: p.label ?? "",
      price: p.price ?? 0,
    })),
    experience: (row.experience ?? []).map((e) => ({
      role: e.role ?? "",
      org: e.org ?? "",
      period: e.period ?? "",
      note: e.note ?? "",
    })),
    education: (row.education ?? []).map((e) => ({
      school: e.school ?? "",
      detail: e.detail ?? "",
      level: e.level ?? "high_school",
    })),
    serviceArea: row.service_area ?? null,
    availability: normalizeAvailability(row.availability),
  };
}
