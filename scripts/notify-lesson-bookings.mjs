// ============================================================================
// One-off announcement of lesson bookings (0090): /schedule.
// ----------------------------------------------------------------------------
// The same message as email-updates/0002_lesson-bookings.html, sent through
// notifyUser(): an in-app notification AND an email to each tutor. The full URL
// in the body becomes a link on /notifications (NotificationsList turns this
// site's own URLs into links).
//
//   node scripts/notify-lesson-bookings.mjs            (dry run, lists only)
//   node scripts/notify-lesson-bookings.mjs --apply    (writes the notifications)
//   node scripts/notify-lesson-bookings.mjs --only you@example.com [--apply]
//                                          (one account only, to test it first)
//   ... --only you@example.com --force --apply
//                                          (send it to that one account again)
//
// WHO: every tutor who can open /schedule: account enabled and not a tutoring
// centre's tutor. Verified or not, hidden or not, managed included.
//
// EMAIL: sent as a "feature" announcement, so a tutor who turned off
// "New features" on /account (profiles.email_announcements, 0096) gets the
// in-app notification only. A tutor whose address was never confirmed is not
// emailed either. Run 0096 first: until the column exists, notifyUser holds
// every announcement email back.
//
// STOPS CLEANLY when Resend refuses an email with a 429 (the daily quota, or
// the rate limit): that tutor's notification is taken back and the run ends,
// so nobody is left with the notification but no email, and a later run just
// carries on from there. Any other email failure is logged and the run goes on.
//
// Safe to re-run: a tutor who already has a `bookings_intro` notification is
// skipped, so nobody is emailed twice. Run it after 0090, 0096 and the app are
// live.
//
// NEEDS: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and to send the
// emails RESEND_API_KEY + EMAIL_FROM (.env.local, then .env; a value already
// set in the environment wins). Without RESEND_API_KEY the email is logged
// instead of sent.
// ============================================================================

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";

const TYPE = "bookings_intro";
const TITLE = "New: a free lesson calendar";
const PARAGRAPHS = [
  "Hey all,",
  "Recently, there's been a lot of these tutor software platforms being sold that help you organise bookings, payments, notes and lessons all on one platform. And they often come with an absurd monthly subscription like $20+/month.",
  "We decided that this is pointless, and built a FREE calendar for students to schedule lessons and for you guys to easily manage lesson times, payments and homework. Feel free to use it, or not, it's completely free, it's kinda like when2meet but for all your students, and you can sync it to your google calendar:",
  "https://www.matchtutor.com.au/schedule",
  "We built this in one day, open to any feedback or suggestions for other tools we can make to help make life easier for y'all. This tutoring stuff shouldn't be monetised and we'll continue to strive to show why these vibecoded software and apps have no moat.",
  "Cheers,\nMatchTutor Team",
];
const BODY = PARAGRAPHS.join("\n\n");

// ── Load env files (no dependency; works on Node 18+) ───────────────────────
// Lifted verbatim from scripts/sync-tutors-audience.mjs.
function loadEnvFiles() {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const name of [".env.local", ".env"]) {
    let raw;
    try {
      raw = readFileSync(resolve(here, "..", name), "utf8");
    } catch {
      continue;
    }
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) process.env[key] = val;
    }
  }
}

loadEnvFiles();

const { NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!NEXT_PUBLIC_SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}

const apply = process.argv.includes("--apply");
const onlyAt = process.argv.indexOf("--only");
const onlyEmail = onlyAt === -1 ? null : (process.argv[onlyAt + 1] || "").trim().toLowerCase();
if (onlyAt !== -1 && !onlyEmail.includes("@")) {
  console.error("--only needs an email address.");
  process.exit(1);
}
const force = process.argv.includes("--force");
if (force && !onlyEmail) {
  console.error("--force only works with --only, so it can never re-send to everyone.");
  process.exit(1);
}
const supabase = createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const PAGE = 1000; // PostgREST's row cap

async function fetchAll(build) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

// The account id behind an email (auth.users is not reachable through PostgREST).
async function userIdForEmail(email) {
  for (let page = 1; page <= 1000; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const users = data?.users ?? [];
    const hit = users.find((u) => (u.email || "").toLowerCase() === email);
    if (hit) return hit.id;
    if (users.length < 1000) return null;
  }
  return null;
}

async function main() {
  let onlyId = null;
  if (onlyEmail) {
    onlyId = await userIdForEmail(onlyEmail);
    if (!onlyId) throw new Error(`No account with the email ${onlyEmail}.`);
  }

  const everyone = await fetchAll(() =>
    supabase
      .from("tutor_profiles")
      .select("id, slug, email_confirmed_at, profile:profiles!inner ( full_name, status )")
      .is("partner_id", null)
      .eq("profile.status", "enabled")
      .order("id")
  );
  const tutors = onlyId ? everyone.filter((t) => t.id === onlyId) : everyone;
  if (onlyId && tutors.length === 0) {
    console.log(`${onlyEmail} is not an enabled, non-centre tutor, so they would not get this.`);
    return;
  }

  const already = new Set(
    (await fetchAll(() => supabase.from("notifications").select("user_id").eq("type", TYPE).order("user_id"))).map(
      (n) => n.user_id
    )
  );
  const todo = force ? tutors : tutors.filter((t) => !already.has(t.id));
  const unconfirmed = todo.filter((t) => !t.email_confirmed_at).length;

  console.log(`${tutors.length} tutors, ${tutors.length - todo.length} already told.`);
  for (const t of todo) {
    console.log(
      `  ${apply ? "notify" : "would notify"}  ${t.profile?.full_name || "(no name)"}  /tutor/${t.slug}` +
        (t.email_confirmed_at ? "" : "  (in-app only, email unconfirmed)")
    );
  }
  console.log(`\n${todo.length - unconfirmed} with a confirmed email, ${unconfirmed} in-app only.`);

  if (!apply) {
    console.log(`Dry run: nothing written or sent. Re-run with --apply to notify ${todo.length} tutors.`);
    return;
  }

  // The app's own notifyUser and email template, so this is the same path
  // (and the same /account switches) as every other notification.
  const { notifyUser } = await import("../lib/notifications.js");
  const { announcementEmail } = await import("../lib/email/send.js");
  const email = { subject: TITLE, html: announcementEmail({ paragraphs: PARAGRAPHS }) };

  let written = 0;
  let emailed = 0;
  let stopped = false;
  for (const t of todo) {
    const startedAt = new Date(Date.now() - 5000).toISOString(); // a little slack for clock skew
    const res = await notifyUser(supabase, t.id, {
      type: TYPE,
      title: TITLE,
      body: BODY,
      category: "feature",
      email: t.email_confirmed_at ? email : undefined,
    });
    if (res.emailError && /\b429\b/.test(res.emailError)) {
      // Out of quota. Take back the notification just written for this tutor
      // (only the row from this attempt) and stop.
      const { error } = await supabase
        .from("notifications")
        .delete()
        .eq("user_id", t.id)
        .eq("type", TYPE)
        .gte("created_at", startedAt);
      console.error(
        `\nResend refused the email for /tutor/${t.slug} (${res.emailError}). ` +
          (error ? "Their notification could NOT be taken back: remove it by hand." : "Their notification was taken back.")
      );
      stopped = true;
      break;
    }
    if (res.emailError) console.error(`  ! email failed for /tutor/${t.slug} (${res.emailError}), notification kept`);
    if (res.ok) written++;
    else console.error(`  ! notification not written for /tutor/${t.slug}`);
    if (res.emailed) emailed++;
    await new Promise((r) => setTimeout(r, 600)); // Resend allows 2 requests a second
  }
  console.log(`\n${stopped ? "Stopped early" : "Done"}: ${written} notifications written, ${emailed} emails sent.`);
  if (stopped) console.log(`${todo.length - written} tutors still to go. Run it again once Resend allows more email.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
