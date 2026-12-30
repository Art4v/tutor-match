// ============================================================================
// Put one tutor BACK into managed setup (the reverse of Publish / Remove).
// ----------------------------------------------------------------------------
//   node scripts/remanage-tutor.mjs                       (dry run, default tutor)
//   node scripts/remanage-tutor.mjs --apply               (writes)
//   node scripts/remanage-tutor.mjs --name "Full Name"    (another tutor, by name)
//   node scripts/remanage-tutor.mjs --id <uuid>           (another tutor, by id)
//
// WHY A SCRIPT: the only way into management is redeem_tutor_invite (service
// role), which refuses a verified tutor, and CHECK
// tutor_profiles_managed_is_hidden_unverified requires a managed tutor to be
// hidden and neither verified nor pending. A published tutor therefore has to
// lose verification first. There is no dashboard action for this, by design
// (Publish has no undo), so this is the deliberate manual route.
//
// WHAT --apply DOES:
//   1. If the tutor is verified or pending: verification_status -> 'none'.
//      The existing triggers then clear the marks seal and cancel an open
//      reviewed draft (0072/0083).
//   2. redeem_tutor_invite: managed_at set, profile hidden, setup row created.
//   3. Deletes the cancelled draft's staged files from `profile-staging`.
//
// KEPT: profile content, public documents, private supporting files and links.
//
// NOT DONE, on purpose: no email or notification to the tutor, no admin alert,
// no History row (admin_actions is written by admin RPCs with a signed-in
// admin), and no cache revalidation (the sitemap, llms files and /tutors pages
// can list the tutor for up to an hour).
//
// REFUSES: an admin account, a tutoring centre's tutor, a disabled account, a
// non-tutor, and a tutor who is already managed.
//
// NEEDS: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (from .env.local,
// or set in the environment to target another database).
// ============================================================================

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { collectStagedPaths } from "../lib/profileRevision.js";

const DEFAULT_NAME = "Dheeraj Raj Jain";
const STAGING_BUCKET = "profile-staging";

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

function argValue(flag) {
  const i = process.argv.indexOf(flag);
  if (i === -1) return null;
  const value = process.argv[i + 1];
  if (!value || value.startsWith("--")) {
    console.error(`${flag} needs a value.`);
    process.exit(1);
  }
  return value;
}

const apply = process.argv.includes("--apply");
const idArg = argValue("--id");
const nameArg = argValue("--name") || DEFAULT_NAME;

const supabase = createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const SELECT =
  "id, slug, visibility, verification_status, marks_status, managed_at, partner_id, " +
  "profile:profiles!inner ( full_name, role, status, is_admin )";

function fail(message) {
  console.error(message);
  process.exit(1);
}

async function findTutor() {
  let query = supabase.from("tutor_profiles").select(SELECT);
  if (idArg) {
    query = query.eq("id", idArg);
  } else {
    // Case-insensitive exact match; any run of spaces in the name matches one
    // or more characters, so "Raj  Jain" style double spaces still resolve.
    const pattern = nameArg.trim().replace(/[%_\\]/g, "\\$&").replace(/\s+/g, "%");
    query = query.ilike("profile.full_name", pattern);
  }
  const { data, error } = await query;
  if (error) throw error;

  const who = idArg ? `id ${idArg}` : `name "${nameArg}"`;
  if (!data || data.length === 0) fail(`No tutor found for ${who}.`);
  if (data.length > 1) {
    console.error(`${data.length} tutors match ${who}. Re-run with --id:`);
    for (const t of data) console.error(`  ${t.id}  ${t.profile?.full_name}  /tutor/${t.slug}`);
    process.exit(1);
  }
  return data[0];
}

async function main() {
  console.log(`Database: ${new URL(NEXT_PUBLIC_SUPABASE_URL).host}`);
  const tutor = await findTutor();
  const p = tutor.profile ?? {};

  const { data: revision, error: revisionError } = await supabase
    .from("tutor_profile_revisions")
    .select("id, status, payload")
    .eq("tutor_id", tutor.id)
    .in("status", ["draft", "pending"])
    .maybeSingle();
  if (revisionError) throw revisionError;
  const staged = collectStagedPaths(revision?.payload);

  console.log(`Tutor:        ${p.full_name}  (${tutor.id})  /tutor/${tutor.slug}`);
  console.log(`Verification: ${tutor.verification_status}`);
  console.log(`Marks seal:   ${tutor.marks_status}`);
  console.log(`Visibility:   ${tutor.visibility}`);
  console.log(`Managed:      ${tutor.managed_at ? `yes, since ${tutor.managed_at}` : "no"}`);
  console.log(`Open draft:   ${revision ? `${revision.status}, ${staged.length} staged file(s)` : "none"}`);
  console.log("");

  // The same refusals redeem_tutor_invite makes, checked up front so nothing
  // is unverified for a tutor the redeem would then turn away.
  if (tutor.managed_at) fail("Already a managed tutor. Nothing to do.");
  if (p.role !== "tutor") fail("Not a tutor account.");
  if (tutor.partner_id) fail("A tutoring centre's tutor cannot be managed.");
  if (p.is_admin) fail("Admin accounts cannot be managed.");
  if (p.status !== "enabled") fail("This account is disabled.");

  const unverify = ["verified", "pending"].includes(tutor.verification_status);
  const verb = apply ? "" : "would ";
  const steps = [];
  if (unverify) {
    const lost = [`verification (${tutor.verification_status})`];
    if (tutor.marks_status !== "none") lost.push(`marks seal (${tutor.marks_status})`);
    if (revision) lost.push(`open ${revision.status} profile changes`);
    steps.push(`${verb}remove ${lost.join(", ")}`);
  }
  steps.push(
    `${verb}mark as managed${tutor.visibility === "hidden" ? "" : ` and hide the profile (now ${tutor.visibility})`}`
  );
  if (unverify && staged.length) steps.push(`${verb}delete ${staged.length} staged draft file(s)`);
  for (const [i, step] of steps.entries()) console.log(`  ${i + 1}. ${step}`);

  if (!apply) {
    console.log("\nDry run: nothing written. Re-run with --apply.");
    return;
  }

  if (unverify) {
    const { error } = await supabase
      .from("tutor_profiles")
      .update({ verification_status: "none", verification_requested_at: null })
      .eq("id", tutor.id);
    if (error) throw error;
  }

  const { data: result, error: redeemError } = await supabase.rpc("redeem_tutor_invite", { p_user_id: tutor.id });
  if (redeemError) {
    if (unverify) console.error("Verification was removed, but the tutor is NOT managed yet. Fix the error and re-run.");
    throw redeemError;
  }

  if (unverify && staged.length) {
    const { error } = await supabase.storage.from(STAGING_BUCKET).remove(staged);
    if (error) console.error("Staged file clean-up failed (delete by hand):", staged, error.message);
  }

  const { data: after, error: afterError } = await supabase
    .from("tutor_profiles")
    .select("visibility, verification_status, marks_status, managed_at")
    .eq("id", tutor.id)
    .single();
  if (afterError) throw afterError;

  console.log(
    `\nDone${result?.already ? " (was already managed)" : ""}: managed since ${after.managed_at}, ` +
      `verification ${after.verification_status}, marks ${after.marks_status}, visibility ${after.visibility}.`
  );
  console.log("Next: /admin/managed-tutors/" + tutor.id);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
