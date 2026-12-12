import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireAdminRequest, readJson } from "@/lib/admin/route";
import { checkRateLimit } from "@/lib/rateLimit";
import { importAvatarFromUrl, ImportError, MAX_URL_LENGTH } from "@/lib/imageImport";
import { assertManagedTutor } from "../shared";

export const runtime = "nodejs";

// POST { tutorId, url } from the admin editor's "Import from URL" field.
// Fetches a HighSchoolTutors listing (or a direct image link), finds the
// photo, validates and re-encodes it (lib/imageImport.js), and responds
//   { dataUrl, sourceUrl, imageUrl, host }
// with the 512x512 JPEG as a data URL for the preview.
//
// It WRITES NOTHING: no Storage object, no row, no History. The photo only
// lands when the admin presses the dialog's Save, which uploads it through
// /api/admin/managed-tutors/upload like any other avatar and passes the
// source to admin_save_managed_tutor_profile for the History entry (0084).
// Cancel the dialog and the preview is simply dropped.
//
// Rate limit: 20 a minute per admin, through lib/rateLimit.js, which is a
// soft per-instance cap (the same limiter the bug-report and reviews routes
// use). Admins are trusted; this only blunts a stuck retry loop.
export async function POST(request) {
  const gate = await requireAdminRequest();
  if (gate.res) return gate.res;

  const limit = checkRateLimit(`avatar-import:${gate.user.id}`, { limit: 20, windowMs: 60_000 });
  if (!limit.allowed) {
    return NextResponse.json({ error: "Too many imports. Wait a minute and try again." }, { status: 429 });
  }

  const body = await readJson(request);
  const url = typeof body?.url === "string" ? body.url.trim() : "";
  if (!url) return NextResponse.json({ error: "Enter a URL." }, { status: 400 });
  if (url.length > MAX_URL_LENGTH) return NextResponse.json({ error: "That URL is too long." }, { status: 400 });

  // Service role only after the admin check above.
  const admin = createSupabaseAdminClient();
  const refused = await assertManagedTutor(admin, body?.tutorId, { editable: true });
  if (refused) return refused;

  try {
    const result = await importAvatarFromUrl(url);
    return NextResponse.json({
      dataUrl: `data:image/jpeg;base64,${result.jpeg.toString("base64")}`,
      sourceUrl: result.sourceUrl,
      imageUrl: result.imageUrl,
      host: result.host,
    });
  } catch (err) {
    if (err instanceof ImportError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[avatar import] failed:", err);
    return NextResponse.json({ error: "Could not import that photo. Please try again." }, { status: 500 });
  }
}
