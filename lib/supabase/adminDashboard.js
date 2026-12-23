// ============================================================================
// Reads for the /admin dashboard (SERVER-ONLY).
// ----------------------------------------------------------------------------
// The only path to dashboard data, the way lib/supabase/tutors.js is for tutor
// data. Queue reads take the SERVICE-ROLE client and are only ever called
// after app/admin/guard.js has confirmed the caller is an admin: the rows they
// return (pending tutors, private reports, any account's email) are not
// readable under RLS. Every WRITE is an admin RPC called by an /api/admin
// route, never from here.
//
// History is the exception: admin_actions has an admin-only SELECT policy
// (0074), so it is read through the caller's own client.
// ============================================================================

const QUEUE_LIMIT = 100;
export const HISTORY_PAGE_SIZE = 50;

/** { verifications, reviews, reports, revisions, invites } via the admin-checked RPC. */
export async function getPendingCounts(supabase) {
  const { data } = await supabase.rpc("admin_pending_counts");
  return {
    verifications: data?.verifications ?? 0,
    reviews: data?.reviews ?? 0,
    reports: data?.reports ?? 0,
    revisions: data?.revisions ?? 0,
    invites: data?.invites ?? 0,
  };
}

// Two kinds of request share this queue (0083): a new tutor asking to be
// verified ("verification") and a verified tutor asking for the marks verified
// seal ("marks"). A tutor is only ever in one of them at a time, since a seal
// request needs verification_status = 'verified'. Oldest first across both.
export async function listVerificationQueue(admin) {
  const select = "id, slug, suburb, city, verification_requested_at, marks_requested_at, profile:profiles!inner ( full_name )";
  const [{ data: fresh }, { data: upgrades }] = await Promise.all([
    admin
      .from("tutor_profiles")
      .select(select)
      .eq("verification_status", "pending")
      .order("verification_requested_at", { ascending: true, nullsFirst: false })
      .limit(QUEUE_LIMIT),
    admin
      .from("tutor_profiles")
      .select(select)
      .eq("marks_status", "pending")
      .order("marks_requested_at", { ascending: true, nullsFirst: false })
      .limit(QUEUE_LIMIT),
  ]);
  const row = (kind) => (t) => ({
    id: t.id,
    kind,
    name: t.profile?.full_name || "Unnamed tutor",
    location: [t.suburb, t.city].filter(Boolean).join(", "),
    slug: t.slug,
    at: kind === "marks" ? t.marks_requested_at : t.verification_requested_at,
  });
  const time = (r) => (r.at ? new Date(r.at).getTime() : Infinity);
  return [...(fresh ?? []).map(row("verification")), ...(upgrades ?? []).map(row("marks"))]
    .sort((a, b) => time(a) - time(b))
    .slice(0, QUEUE_LIMIT);
}

export async function listReviewQueue(admin) {
  const { data: rows } = await admin
    .from("reviews")
    .select("id, tutor_id, partner_id, student_id, rating, body, duration_months, created_at")
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(QUEUE_LIMIT);
  const reviews = rows ?? [];
  const names = await profileNames(admin, reviews.flatMap((r) => [r.student_id, r.tutor_id]));
  const companies = await companyNames(admin, reviews.map((r) => r.partner_id));
  return reviews.map((r) => ({
    id: r.id,
    rating: r.rating,
    body: r.body,
    durationMonths: r.duration_months ?? null,
    at: r.created_at,
    studentName: names.get(r.student_id) || "A student",
    subjectName: r.partner_id ? companies.get(r.partner_id) || "a tutoring centre" : names.get(r.tutor_id) || "a tutor",
  }));
}

export async function listReportQueue(admin) {
  const { data: rows } = await admin
    .from("reports")
    .select("id, reporter_id, reported_id, review_id, category, created_at")
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(QUEUE_LIMIT);
  const reports = rows ?? [];
  const names = await profileNames(admin, reports.flatMap((r) => [r.reporter_id, r.reported_id]));
  return reports.map((r) => ({
    id: r.id,
    category: r.category,
    aboutAReview: !!r.review_id || r.category === "inappropriate_review",
    at: r.created_at,
    reporterName: names.get(r.reporter_id) || "A user",
    reportedName: names.get(r.reported_id) || "another user",
  }));
}

export async function listRevisionQueue(admin) {
  const { data: rows } = await admin
    .from("tutor_profile_revisions")
    .select("id, tutor_id, submitted_at")
    .eq("status", "pending")
    .order("submitted_at", { ascending: true })
    .limit(QUEUE_LIMIT);
  const revisions = rows ?? [];
  const names = await profileNames(admin, revisions.map((r) => r.tutor_id));
  return revisions.map((r) => ({
    id: r.id,
    tutorName: names.get(r.tutor_id) || "A tutor",
    at: r.submitted_at,
  }));
}

/** Setup stages (0081) in which the next move is an admin's. */
export const ADMIN_TURN_STAGES = ["setup", "changes_requested", "approved"];

// tutor_managed_setup has no client policies, so it is read with the service
// role. A managed tutor with no row is in `setup`.
function setupFromRow(row) {
  return {
    stage: row?.stage ?? "setup",
    sentAt: row?.sent_at ?? null,
    emailedAt: row?.emailed_at ?? null,
    respondedAt: row?.responded_at ?? null,
    adminMessage: row?.admin_message ?? null,
    changeNote: row?.change_note ?? null,
    tutorNote: row?.tutor_note ?? null,
    tutorNoteUpdatedAt: row?.tutor_note_updated_at ?? null,
  };
}

/**
 * Tutors in managed setup (0076, 0081), newest first, each with its stage.
 */
export async function listManagedTutors(admin) {
  const { data } = await admin
    .from("tutor_profiles")
    .select(
      "id, slug, managed_at, invite_materials_submitted_at, admin_edited_at, profile:profiles!inner ( full_name )"
    )
    .not("managed_at", "is", null)
    .is("partner_id", null)
    .order("managed_at", { ascending: false })
    .limit(QUEUE_LIMIT * 5);
  const rows = data ?? [];
  const { data: setups } = rows.length
    ? await admin
        .from("tutor_managed_setup")
        .select("tutor_id, stage, sent_at, responded_at, tutor_note")
        .in("tutor_id", rows.map((t) => t.id))
    : { data: [] };
  const byTutor = new Map((setups ?? []).map((s) => [s.tutor_id, s]));
  return rows.map((t) => {
    const setup = setupFromRow(byTutor.get(t.id));
    return {
      id: t.id,
      name: t.profile?.full_name || "Unnamed tutor",
      slug: t.slug,
      managedAt: t.managed_at,
      materialsSubmitted: !!t.invite_materials_submitted_at,
      stage: setup.stage,
      sentAt: setup.sentAt,
      respondedAt: setup.respondedAt,
      hasNote: !!setup.tutorNote,
      unsentChanges: hasUnsentChanges(setup.stage, t.admin_edited_at, setup.sentAt),
    };
  });
}

/**
 * An admin edited the profile and the tutor has not been sent that version:
 * the profile is with the admins (setup / changes_requested) and the last
 * admin edit is newer than the last send, or it was never sent. Recall keeps
 * sent_at, so a recalled profile only counts once it is edited again.
 */
export function hasUnsentChanges(stage, adminEditedAt, sentAt) {
  if (stage !== "setup" && stage !== "changes_requested") return false;
  if (!adminEditedAt) return false;
  if (!sentAt) return true;
  return new Date(adminEditedAt).getTime() > new Date(sentAt).getTime();
}

/**
 * One managed tutor for /admin/managed-tutors/[id], with the private signup
 * materials as short-lived signed URLs and the setup state (stage, the
 * tutor's note, their change request). Null when the account is not a managed
 * tutor (any more).
 */
export async function getManagedTutorForAdmin(admin, tutorId) {
  const { data: t } = await admin
    .from("tutor_profiles")
    .select(
      "id, slug, visibility, verification_status, managed_at, invite_materials_submitted_at, admin_edited_at, partner_id, profile:profiles!inner ( full_name, status, is_admin )"
    )
    .eq("id", tutorId)
    .maybeSingle();
  if (!t || !t.managed_at || t.partner_id) return null;

  const [{ data: auth }, { data: materials }, { data: setupRow }] = await Promise.all([
    admin.auth.admin.getUserById(tutorId),
    admin
      .from("tutor_invite_materials")
      .select("id, kind, storage_path, title, url, position")
      .eq("tutor_id", tutorId)
      .order("kind")
      .order("position"),
    admin.from("tutor_managed_setup").select("*").eq("tutor_id", tutorId).maybeSingle(),
  ]);

  const docs = (materials ?? []).filter((m) => m.kind === "document");
  const links = (materials ?? []).filter((m) => m.kind === "link").map((m) => ({ id: m.id, url: m.url }));
  let signed = [];
  if (docs.length) {
    const { data } = await admin.storage
      .from("tutor-invite-materials")
      .createSignedUrls(docs.map((d) => d.storage_path), 60 * 10);
    signed = data ?? [];
  }

  return {
    id: t.id,
    name: t.profile?.full_name || "Unnamed tutor",
    accountStatus: t.profile?.status,
    isAdmin: !!t.profile?.is_admin,
    email: auth?.user?.email ?? null,
    emailConfirmed: !!auth?.user?.email_confirmed_at,
    slug: t.slug,
    visibility: t.visibility,
    verificationStatus: t.verification_status,
    managedAt: t.managed_at,
    materialsSubmittedAt: t.invite_materials_submitted_at,
    adminEditedAt: t.admin_edited_at,
    documents: docs.map((d, i) => ({ id: d.id, title: d.title, url: signed[i]?.signedUrl ?? null })),
    links,
    setup: setupFromRow(setupRow),
  };
}

/** Every company, hidden and claimed included, newest first. */
export async function listCompaniesForAdmin(supabase) {
  // list_partners_for_inviter (0068) re-checks the caller is an admin (0074).
  const { data, error } = await supabase.rpc("list_partners_for_inviter");
  return { companies: data ?? [], failed: Boolean(error) };
}

export const USERS_PAGE_SIZE = 50;

/**
 * The /admin/users badge filter. `verified` is the tick alone: a seal holder
 * shows only the seal (0083), so they are listed under `marks`, not here.
 */
export const USER_BADGE_FILTERS = [
  { value: "verified", label: "Verified (tick)" },
  { value: "marks", label: "Marks verified (seal)" },
  { value: "marks_pending", label: "Seal requested" },
];

/**
 * Account search for /admin/users: by name (profiles.full_name) or exact
 * email, optionally narrowed to a badge (USER_BADGE_FILTERS), paged.
 * Email lookup goes through the auth admin API because profiles has no
 * email column. Returns { users, total, page, pageSize }.
 */
export async function searchUsers(admin, { q = "", badge = "", page = 1 } = {}) {
  const term = (q ?? "").trim();
  const size = USERS_PAGE_SIZE;
  const current = Math.max(1, Number(page) || 1);
  const empty = { users: [], total: 0, page: current, pageSize: size };

  let emailId = null;
  if (term.includes("@")) {
    emailId = await userIdByEmail(admin, term);
    if (!emailId) return empty;
  }

  // A badge filter needs the tutor row, so the embed turns inner and filters
  // on it; otherwise it stays a left join, read only for the row chips.
  const filtered = USER_BADGE_FILTERS.some((f) => f.value === badge);
  const embed = filtered ? "tutor:tutor_profiles!inner" : "tutor:tutor_profiles";
  let query = admin
    .from("profiles")
    .select(
      `id, full_name, role, status, is_admin, can_author_articles, created_at, ${embed} ( verification_status, marks_status )`,
      { count: "exact" },
    )
    .order("created_at", { ascending: false })
    .order("id")
    .range((current - 1) * size, current * size - 1);

  if (emailId) {
    query = query.eq("id", emailId);
  } else if (term) {
    query = query.ilike("full_name", `%${term.replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
  }
  if (badge === "verified") {
    query = query.eq("tutor.verification_status", "verified").neq("tutor.marks_status", "verified");
  } else if (badge === "marks") {
    query = query.eq("tutor.marks_status", "verified");
  } else if (badge === "marks_pending") {
    query = query.eq("tutor.marks_status", "pending");
  }

  const { data, count } = await query;
  return { users: data ?? [], total: count ?? 0, page: current, pageSize: size };
}

/** One account for /admin/users/[id], or null. */
export async function getUserForAdmin(admin, userId) {
  const { data: profile } = await admin
    .from("profiles")
    .select("id, full_name, role, status, is_admin, can_author_articles, created_at")
    .eq("id", userId)
    .maybeSingle();
  if (!profile) return null;

  const [{ data: auth }, { data: tutor }, { data: company }] = await Promise.all([
    admin.auth.admin.getUserById(userId),
    admin
      .from("tutor_profiles")
      .select("slug, verification_status, marks_status, visibility, partner_id, managed_at")
      .eq("id", userId)
      .maybeSingle(),
    admin.from("partners").select("name, slug").eq("owner_id", userId).maybeSingle(),
  ]);

  return {
    ...profile,
    email: auth?.user?.email ?? null,
    lastSignInAt: auth?.user?.last_sign_in_at ?? null,
    tutor: tutor ?? null,
    company: company ?? null,
  };
}

/** Admins, for the History filter (name + id). */
export async function listAdmins(admin) {
  const { data } = await admin.from("profiles").select("id, full_name").eq("is_admin", true).order("full_name");
  return data ?? [];
}

/**
 * History rows, newest first, through the caller's client (admin-only RLS).
 * filters: { adminId, action, from, to, targetType, targetId, page }.
 * `from` / `to` are YYYY-MM-DD dates in Sydney time, `to` inclusive.
 */
export async function listHistory(supabase, filters = {}) {
  const page = Math.max(1, Number(filters.page) || 1);
  const size = filters.pageSize ?? HISTORY_PAGE_SIZE;
  let query = supabase
    .from("admin_actions")
    .select("id, admin_id, admin_name, action, target_type, target_id, target_label, reason, details, created_at", { count: "exact" })
    .order("created_at", { ascending: false })
    .range((page - 1) * size, page * size - 1);

  if (filters.adminId) query = query.eq("admin_id", filters.adminId);
  if (filters.action) query = query.like("action", `${filters.action}%`);
  if (filters.targetType) query = query.eq("target_type", filters.targetType);
  if (filters.targetId) query = query.eq("target_id", filters.targetId);
  if (isDate(filters.from)) query = query.gte("created_at", sydneyMidnight(filters.from));
  if (isDate(filters.to)) query = query.lt("created_at", sydneyMidnight(filters.to, 1));

  const { data, count } = await query;
  return { rows: data ?? [], total: count ?? 0, page, pageSize: size };
}

/**
 * The latest History row for one target (the "decided by" line), optionally
 * only of actions starting with `actionPrefix` (see lastAdminAction).
 */
export async function lastActionFor(supabase, targetType, targetId, actionPrefix = null) {
  const { rows } = await listHistory(supabase, {
    targetType,
    targetId,
    pageSize: 1,
    ...(actionPrefix ? { action: actionPrefix } : {}),
  });
  return rows[0] ?? null;
}

// ── internals ────────────────────────────────────────────────────────────────

async function profileNames(admin, ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map();
  const { data } = await admin.from("profiles").select("id, full_name").in("id", unique);
  return new Map((data ?? []).map((p) => [p.id, p.full_name]));
}

async function companyNames(admin, ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map();
  const { data } = await admin.from("partners").select("id, name").in("id", unique);
  return new Map((data ?? []).map((p) => [p.id, p.name]));
}

// auth.admin has no lookup by email, so page through users. Fine at this
// site's size; revisit if accounts reach the tens of thousands.
async function userIdByEmail(admin, email) {
  const target = email.toLowerCase();
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return null;
    const hit = data?.users?.find((u) => u.email?.toLowerCase() === target);
    if (hit) return hit.id;
    if (!data?.users || data.users.length < 1000) return null;
  }
  return null;
}

function isDate(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

// Midnight in Sydney on `ymd` (+ `addDays`), as an ISO instant. The offset is
// read from Intl so daylight saving is right on either side of the change.
function sydneyMidnight(ymd, addDays = 0) {
  const [y, m, d] = ymd.split("-").map(Number);
  const utcGuess = new Date(Date.UTC(y, m - 1, d + addDays));
  const offset = new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Sydney", timeZoneName: "longOffset" })
    .formatToParts(utcGuess)
    .find((p) => p.type === "timeZoneName")?.value; // "GMT+10:00"
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(offset ?? "");
  const minutes = match ? (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) : 0;
  return new Date(utcGuess.getTime() - minutes * 60000).toISOString();
}
