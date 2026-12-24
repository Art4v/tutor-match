import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { notifyUser } from "@/lib/notifications";
import { managedTutorPublishedEmail } from "@/lib/email/send";
import { purgeVerificationDocs } from "@/lib/admin/verificationDocs";
import { sweepInviteMaterials } from "@/lib/supabase/storage";
import {
  requireAdminRequest,
  readJson,
  cleanReason,
  adminRpcErrorResponse,
  originOf,
  revalidateIndexable,
} from "@/lib/admin/route";
import { isUuid } from "../shared";

export const runtime = "nodejs";

// POST { tutorId, marks?, reason? } (0086). Publish: the end of management.
// admin_publish_managed_tutor, from any pre-publish state, makes the tutor
// verified (with the marks verified seal when `marks`), public and no longer
// managed, in one transaction. What SQL cannot do follows: the private files
// (0079, and any signup materials left from 0076) are removed from Storage, the
// indexable pages are refreshed, and the tutor is told.
export async function POST(request) {
  const gate = await requireAdminRequest();
  if (gate.res) return gate.res;
  const { supabase } = gate;

  const body = await readJson(request);
  if (!isUuid(body?.tutorId)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const marks = body.marks === true;
  const reason = cleanReason(body.reason);

  const { data: result, error } = await supabase.rpc("admin_publish_managed_tutor", {
    p_tutor_id: body.tutorId,
    p_marks: marks,
    p_reason: reason,
  });
  if (error) return adminRpcErrorResponse(error, "Could not publish this tutor, please try again.");

  revalidateIndexable(revalidatePath);
  const admin = createSupabaseAdminClient();
  let purgeFailed = false;
  if (admin) {
    // Until 0087: the whole old folder, not only the rows (see the opt-out route).
    await sweepInviteMaterials(admin, body.tutorId, { extra: Array.isArray(result?.materials) ? result.materials : [] });
    // Reaching verified (and the seal) flagged the private files (0079, 0083).
    purgeFailed = !(await purgeVerificationDocs(admin, body.tutorId)).ok;
  }

  const origin = originOf(request);
  await notifyUser(admin, body.tutorId, {
    type: "managed_tutor_published",
    title: "Your profile is live ✓",
    body:
      reason ||
      (marks
        ? "Your profile is public and shows the marks verified seal. It is yours to manage from here."
        : "Your profile is public and shows the verified badge. It is yours to manage from here."),
    email: {
      subject: "Your MatchTutor profile is live ✓",
      html: managedTutorPublishedEmail({
        name: result?.name,
        reason,
        marks,
        profileUrl: result?.slug ? `${origin}/tutor/${result.slug}` : `${origin}/profile`,
      }),
    },
  });
  return NextResponse.json({ ok: true, status: result?.status ?? "verified", marks, purgeFailed });
}
