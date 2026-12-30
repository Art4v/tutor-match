// ============================================================================
// notifyUser — the single path for sending a user a notification (SERVER-ONLY).
// ----------------------------------------------------------------------------
// Inserts a `notifications` row AND emails the user. Centralised so the rule
// "every notification is also emailed" holds for both verification events.
//
// Takes the service-role admin client (lib/supabase/admin.js) because:
//   * the notifications table has no INSERT RLS policy (rows are server-written)
//   * the user's email is read via auth.admin.getUserById
//
// Never throws — the DB state that triggered the notification is already
// committed, so a notify failure is logged, not propagated.
//
// The email half respects the recipient's two switches on /account (0096):
// profiles.email_notifications for `category: "activity"` (the default: their
// messages, lessons, reviews and admin decisions) and profiles.email_announcements
// for `category: "feature"` (new features). The in-app row is written either way.
//
// The import below is relative, not "@/", so a plain Node script can load this
// file (scripts/notify-lesson-bookings.mjs does).
// ============================================================================

import { sendEmail, welcomeEmail } from "./email/send.js";

// Which profiles column switches each category's emails off.
const EMAIL_SWITCH = { activity: "email_notifications", feature: "email_announcements" };

// May this user be emailed for this category? A failed read (the column is
// missing until 0096 runs, or the query errors) keeps account emails flowing,
// since those can matter, and holds back an announcement, since emailing
// someone who opted out is the worse mistake there.
async function emailAllowed(admin, userId, category) {
  const column = EMAIL_SWITCH[category] ?? EMAIL_SWITCH.activity;
  try {
    const { data, error } = await admin.from("profiles").select(column).eq("id", userId).maybeSingle();
    if (error || !data) {
      if (error) console.error("[notify] could not read the email preference:", error);
      return category !== "feature";
    }
    return data[column] !== false;
  } catch (err) {
    console.error("[notify] email preference check threw:", err);
    return category !== "feature";
  }
}

/**
 * @param admin  service-role Supabase client (createSupabaseAdminClient())
 * @param userId auth.users.id of the recipient
 * @param opts   { type, title, body, email: { subject, html }, category? }
 *               category is "activity" (default) or "feature"; it picks which
 *               /account switch can silence the email.
 * Returns { ok, error?, emailed, emailError? }. emailError is set only when a
 * send was attempted and failed (e.g. "Resend 429"), never when the email was
 * skipped on purpose.
 */
export async function notifyUser(admin, userId, { type, title, body, email, category = "activity" }) {
  if (!admin) {
    console.warn("[notify] no admin client (SUPABASE_SERVICE_ROLE_KEY unset) — skipping notification");
    return { ok: false, error: "no-admin-client" };
  }
  let emailed = false;
  let emailError = null;

  // 1. Persist the in-app notification.
  const { error: insertErr } = await admin
    .from("notifications")
    .insert({ user_id: userId, type, title, body: body ?? null });
  if (insertErr) {
    console.error("[notify] failed to insert notification:", insertErr);
    // Fall through — still try to email, the two aren't transactional.
  }

  // 2. Email the user (resolve their address via the admin API), unless they
  //    turned this kind of email off.
  if (email && (await emailAllowed(admin, userId, category))) {
    try {
      const { data, error } = await admin.auth.admin.getUserById(userId);
      const to = data?.user?.email;
      if (error || !to) {
        console.error("[notify] could not resolve user email:", error);
      } else {
        const sent = await sendEmail({ to, subject: email.subject, html: email.html });
        emailed = Boolean(sent?.ok && !sent.skipped);
        if (!sent?.ok) emailError = sent?.error || "send failed";
      }
    } catch (err) {
      console.error("[notify] email step threw:", err);
      emailError = String(err);
    }
  }

  return { ok: !insertErr, emailed, ...(emailError ? { emailError } : {}) };
}

// ============================================================================
// sendWelcomeIfNeeded — one-time welcome notification + email for a new user.
// ----------------------------------------------------------------------------
// Called from /auth/callback once an account is confirmed (email signup) or on
// first OAuth sign-in. Idempotent WITHOUT a schema change: the welcome is sent
// only when no prior `type='welcome'` notification exists for the user, so the
// row itself is the "already welcomed" marker — re-clicking a confirm link or
// signing in with Google again never re-sends. Never throws.
// ============================================================================

/**
 * @param admin  service-role Supabase client (createSupabaseAdminClient())
 * @param userId auth.users.id of the new user
 * @param opts   { name, origin } — display name (for the greeting) + request origin (for the CTA link)
 */
export async function sendWelcomeIfNeeded(admin, userId, { name, origin } = {}) {
  if (!admin) {
    console.warn("[welcome] no admin client (SUPABASE_SERVICE_ROLE_KEY unset) — skipping welcome");
    return { ok: false, error: "no-admin-client" };
  }

  try {
    // Guard: bail if this user has already been welcomed.
    const { data: existing, error: selErr } = await admin
      .from("notifications")
      .select("id")
      .eq("user_id", userId)
      .eq("type", "welcome")
      .limit(1)
      .maybeSingle();
    if (selErr) {
      console.error("[welcome] could not check for existing welcome:", selErr);
      return { ok: false, error: "check-failed" };
    }
    if (existing) return { ok: true, skipped: true };
  } catch (err) {
    console.error("[welcome] welcome check threw:", err);
    return { ok: false, error: String(err) };
  }

  return notifyUser(admin, userId, {
    type: "welcome",
    title: "Welcome to MatchTutor 👋",
    body: "Your account is ready. Browse tutors to find the right match.",
    email: {
      subject: "Welcome to MatchTutor",
      html: welcomeEmail({ name, ctaUrl: origin ? `${origin}/browse` : undefined }),
    },
  });
}
