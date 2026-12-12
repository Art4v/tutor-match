import { NextResponse } from "next/server";
import { requireAdminRequest, readJson, adminRpcErrorResponse } from "@/lib/admin/route";
import { isUuid } from "../shared";

export const runtime = "nodejs";

// POST { tutorId, payload, expectedUpdatedAt, avatarImport? } from the admin editor (0076).
// avatarImport { sourceUrl, imageUrl } marks a photo imported from a URL (0084).
// payload is exactly what save_tutor_profile takes (buildSaveProfilePayload +
// full_name). The write is admin_save_managed_tutor_profile, through the
// caller's own client. expectedUpdatedAt is the version the editor holds: a
// newer profile (another admin's save) is refused with 409, since the payload
// would silently revert it. Responds with the new version.
//
// Since 0081 a save emails nobody and revalidates nothing: the profile is
// hidden for the whole of setup, and the tutor hears about it once, when an
// admin sends it to them for approval. A profile that is with the tutor
// (sent or approved) is refused with 409 (hint setup_locked).
export async function POST(request) {
  const gate = await requireAdminRequest();
  if (gate.res) return gate.res;
  const { supabase } = gate;

  const body = await readJson(request);
  if (!isUuid(body?.tutorId) || !body?.payload || typeof body.payload !== "object") {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const args = {
    p_tutor_id: body.tutorId,
    p_payload: body.payload,
    p_expected_updated_at: typeof body.expectedUpdatedAt === "string" ? body.expectedUpdatedAt : null,
  };
  // An avatar imported from a URL (0084): the source goes to History. Only
  // sent when present, so a plain save still matches the 3-argument call.
  const imp = body.avatarImport;
  if (imp && typeof imp.sourceUrl === "string") {
    args.p_avatar_import = {
      source_url: imp.sourceUrl.slice(0, 2048),
      image_url: typeof imp.imageUrl === "string" ? imp.imageUrl.slice(0, 2048) : null,
    };
  }
  const { data, error } = await supabase.rpc("admin_save_managed_tutor_profile", args);
  if (error) {
    if (error.hint === "invalid_image_url") {
      return NextResponse.json({ error: "That photo could not be saved. Please upload it again." }, { status: 400 });
    }
    if (error.hint === "stale_profile") {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    return adminRpcErrorResponse(error, "Could not save the profile, please try again.");
  }

  const droppedSubjects = Array.isArray(data?.dropped_subjects) ? data.dropped_subjects : [];
  return NextResponse.json({ ok: true, changed: !!data?.changed, droppedSubjects, updatedAt: data?.updated_at ?? null });
}
