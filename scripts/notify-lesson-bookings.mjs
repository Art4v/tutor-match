// ============================================================================
// One-off announcement of lesson bookings (0090): /schedule.
// ----------------------------------------------------------------------------
// The same message as email-updates/0002_lesson-bookings.html, as an in-app
// notification. The full URL in the body becomes a link on /notifications
// (NotificationsList turns this site's own URLs into links).
//
//   node scripts/notify-lesson-bookings.mjs            (dry run, lists only)
//   node scripts/notify-lesson-bookings.mjs --apply    (writes the notifications)
//
// WHO: every tutor who can open /schedule: account enabled and not a tutoring
// centre's tutor. Verified or not, hidden or not, managed included.
//
// NO EMAIL, by decision, like scripts/notify-marks-seal.mjs: it inserts into
// `notifications` directly with the service role instead of going through
// notifyUser().
//
// Safe to re-run: a tutor who already has a `bookings_intro` notification is
// skipped. Run it after 0090 and the app are live.
//
// NEEDS: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (.env.local, then
// .env; a value already set in the environment wins).
// ============================================================================

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";

const TYPE = "bookings_intro";
const TITLE = "New: a free lesson calendar";
const BODY = [
  "Hey all,",
  "Recently, there's been a lot of these tutor software platforms being sold that help you organise bookings, payments, notes and lessons all on one platform. And they often come with an absurd monthly subscription like $20+/month.",
  "We decided that this is pointless, and built a FREE calendar for students to schedule lessons and for you guys to easily manage lesson times, payments and homework. Feel free to use it, or not, it's completely free, it's kinda like when2meet but for all your students, and you can sync it to your google calendar:",
  "https://www.matchtutor.com.au/schedule",
  "We built this in one day, open to any feedback or suggestions for other tools we can make to help make life easier for y'all. This tutoring stuff shouldn't be monetised and we'll continue to strive to show why these vibecoded software and apps have no moat.",
  "Cheers,\nMatchTutor Team",
].join("\n\n");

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

async function main() {
  const tutors = await fetchAll(() =>
    supabase
      .from("tutor_profiles")
      .select("id, slug, profile:profiles!inner ( full_name, status )")
      .is("partner_id", null)
      .eq("profile.status", "enabled")
      .order("id")
  );

  const already = new Set(
    (await fetchAll(() => supabase.from("notifications").select("user_id").eq("type", TYPE).order("user_id"))).map(
      (n) => n.user_id
    )
  );
  const todo = tutors.filter((t) => !already.has(t.id));

  console.log(`${tutors.length} tutors, ${tutors.length - todo.length} already told.`);
  for (const t of todo) {
    console.log(`  ${apply ? "notify" : "would notify"}  ${t.profile?.full_name || "(no name)"}  /tutor/${t.slug}`);
  }

  if (!apply) {
    console.log(`\nDry run: nothing written. Re-run with --apply to notify ${todo.length} tutors.`);
    return;
  }

  for (let i = 0; i < todo.length; i += 200) {
    const batch = todo.slice(i, i + 200).map((t) => ({ user_id: t.id, type: TYPE, title: TITLE, body: BODY }));
    const { error } = await supabase.from("notifications").insert(batch);
    if (error) throw error;
  }
  console.log(`\nDone: ${todo.length} notifications written.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
