// ============================================================================
// One-off move after migration 0086 (managed tutors published by an admin).
// ----------------------------------------------------------------------------
// 0086 merged the Quick join signup materials (0076: tutor_invite_materials +
// the private `tutor-invite-materials` bucket) into the private supporting
// documents store (0079: tutor_verification_documents + `verification-documents`).
// SQL cannot copy or delete Storage files (storage.protect_delete), so this
// script does the move:
//
//   * Managed tutors: each signup document is copied to
//     verification-documents/<tutor_id>/<same file name> and registered as a
//     0079 file row (its title becomes the file name); each link becomes a 0079
//     link row. Then the old files and rows are removed.
//   * Tutors who are no longer managed (published or opted out before 0086):
//     their leftover signup materials are deleted, not copied, as they would
//     have been at release.
//
// A tutor whose total would go over the 0079 caps (10 files, 5 links) is
// reported and left untouched, never truncated: sort them out by hand (remove
// some of their 0079 files, or copy the extra ones somewhere admins keep), then
// re-run. 0087 refuses to run while any signup materials remain.
//
//   node scripts/migrate-invite-materials.mjs            (dry run, lists only)
//   node scripts/migrate-invite-materials.mjs --apply    (copies and deletes)
//
// Safe to re-run: a file already at its destination, or a link already
// registered, is not added twice, and a second run finds nothing to move.
//
// NEEDS: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (from .env.local).
// ============================================================================

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";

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

const APPLY = process.argv.includes("--apply");
const OLD_BUCKET = "tutor-invite-materials";
const NEW_BUCKET = "verification-documents";
const MAX_FILES = 10; // mirrored by add_verification_document
const MAX_LINKS = 5; // mirrored by add_verification_link

const admin = createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function fail(what, error) {
  console.error(`${what}:`, error?.message || error);
  process.exit(1);
}

/** Every file path directly inside `<folder>/` of a bucket. */
async function listFolder(bucket, folder) {
  const { data, error } = await admin.storage.from(bucket).list(folder, { limit: 1000 });
  if (error) fail(`Could not list ${bucket}/${folder}`, error);
  // Folder placeholders come back with a null id; files have one.
  return (data ?? []).filter((f) => f?.id && f.name).map((f) => `${folder}/${f.name}`);
}

async function copyFile(fromPath, toPath) {
  const { data: blob, error: dlErr } = await admin.storage.from(OLD_BUCKET).download(fromPath);
  if (dlErr || !blob) fail(`Could not download ${OLD_BUCKET}/${fromPath}`, dlErr);
  const { error: upErr } = await admin.storage
    .from(NEW_BUCKET)
    .upload(toPath, blob, { contentType: blob.type || undefined, upsert: false });
  if (upErr) fail(`Could not upload ${NEW_BUCKET}/${toPath}`, upErr);
}

// ── Read everything ─────────────────────────────────────────────────────────
const { data: rows, error: rowsErr } = await admin
  .from("tutor_invite_materials")
  .select("id, tutor_id, kind, storage_path, title, url, position, created_at")
  .order("tutor_id")
  .order("kind")
  .order("position");
if (rowsErr) fail("Could not read tutor_invite_materials (has 0087 already run?)", rowsErr);

const byTutor = new Map();
for (const r of rows ?? []) {
  if (!byTutor.has(r.tutor_id)) byTutor.set(r.tutor_id, []);
  byTutor.get(r.tutor_id).push(r);
}

const ids = [...byTutor.keys()];
const managed = new Set();
for (let i = 0; i < ids.length; i += 200) {
  const { data, error } = await admin
    .from("tutor_profiles")
    .select("id, managed_at")
    .in("id", ids.slice(i, i + 200));
  if (error) fail("Could not read tutor_profiles", error);
  for (const t of data ?? []) if (t.managed_at) managed.add(t.id);
}

let movedFiles = 0;
let movedLinks = 0;
let deletedFiles = 0;
const overCap = [];

for (const [tutorId, materials] of byTutor) {
  const docs = materials.filter((m) => m.kind === "document");
  const links = materials.filter((m) => m.kind === "link");
  // Files in the old folder include uploads that were never registered.
  const oldFiles = await listFolder(OLD_BUCKET, tutorId);

  if (!managed.has(tutorId)) {
    console.log(`delete     ${tutorId}  not managed: ${oldFiles.length} file(s), ${materials.length} row(s)`);
    if (APPLY) {
      if (oldFiles.length) {
        const { error } = await admin.storage.from(OLD_BUCKET).remove(oldFiles);
        if (error) fail(`Could not remove ${OLD_BUCKET} files for ${tutorId}`, error);
      }
      const { error } = await admin.from("tutor_invite_materials").delete().eq("tutor_id", tutorId);
      if (error) fail(`Could not delete materials rows for ${tutorId}`, error);
    }
    deletedFiles += oldFiles.length;
    continue;
  }

  const { data: existing, error: exErr } = await admin.rpc("list_tutor_verification_documents", {
    p_tutor_id: tutorId,
  });
  if (exErr) fail(`Could not read 0079 rows for ${tutorId} (has 0086 run?)`, exErr);
  const active = (existing ?? []).filter((d) => !d.purge_requested_at);
  const havePaths = new Set(active.filter((d) => d.kind === "file").map((d) => d.storage_path));
  const haveUrls = new Set(active.filter((d) => d.kind === "link").map((d) => d.url));

  const newDocs = docs
    .map((d) => ({ ...d, to: `${tutorId}/${d.storage_path.split("/").pop()}` }))
    .filter((d) => !havePaths.has(d.to));
  const newLinks = links.filter((l) => !haveUrls.has(l.url));

  const fileTotal = havePaths.size + newDocs.length;
  const linkTotal = haveUrls.size + newLinks.length;
  if (fileTotal > MAX_FILES || linkTotal > MAX_LINKS) {
    overCap.push({ tutorId, fileTotal, linkTotal });
    console.log(`OVER CAP   ${tutorId}  would hold ${fileTotal} file(s) and ${linkTotal} link(s); left untouched`);
    continue;
  }

  console.log(`move       ${tutorId}  ${newDocs.length} file(s), ${newLinks.length} link(s)`);
  if (APPLY) {
    for (const d of newDocs) {
      await copyFile(d.storage_path, d.to);
      const { error } = await admin.from("tutor_verification_documents").insert({
        tutor_id: tutorId,
        kind: "file",
        storage_path: d.to,
        file_name: d.title,
        uploaded_at: d.created_at,
      });
      if (error) fail(`Could not register ${d.to}`, error);
    }
    for (const l of newLinks) {
      const { error } = await admin.from("tutor_verification_documents").insert({
        tutor_id: tutorId,
        kind: "link",
        url: l.url,
        uploaded_at: l.created_at,
      });
      if (error) fail(`Could not register a link for ${tutorId}`, error);
    }
    if (oldFiles.length) {
      const { error } = await admin.storage.from(OLD_BUCKET).remove(oldFiles);
      if (error) fail(`Could not remove ${OLD_BUCKET} files for ${tutorId}`, error);
    }
    const { error } = await admin.from("tutor_invite_materials").delete().eq("tutor_id", tutorId);
    if (error) fail(`Could not delete materials rows for ${tutorId}`, error);
  }
  movedFiles += newDocs.length;
  movedLinks += newLinks.length;
}

console.log("");
console.log(
  `${APPLY ? "Moved" : "Would move"} ${movedFiles} file(s) and ${movedLinks} link(s); ` +
    `${APPLY ? "deleted" : "would delete"} ${deletedFiles} file(s) of tutors no longer managed.`
);
if (overCap.length) {
  console.log(`${overCap.length} tutor(s) are over the caps and were left untouched. 0087 will refuse to run until they are resolved.`);
}
if (!APPLY) console.log("Dry run. Re-run with --apply to make these changes.");
