import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { notifyUser } from "@/lib/notifications";
import { managedTutorRemovedEmail } from "@/lib/email/send";
import { removeStagedFiles } from "@/lib/supabase/storage";
import { requireAdminRequest, readJson, cleanReason, adminRpcErrorResponse, originOf } from "@/lib/admin/route";
import { isUuid } from "../shared";

export const runtime = "nodejs";

// POST { tutorId, reason } (0088). Remove a tutor from management without
// publishing: the admin's side of the tutor's own opt-out, with the same end
// state. They become an ordinary unverified tutor whose profile stays hidden;
// the content an admin built and their private files and links are kept. The
// reason is required, because the tutor is notified and emailed it. Quick join
// can opt them in again. Nothing public changes (a managed tutor is never
// listed), so there is nothing to revalidate.
export async function POST(request) {
  const gate = await requireAdminRequest();
  if (gate.res) return gate.res;
  const { supabase } = gate;

  const body = await readJson(request);
  if (!isUuid(body?.tutorId)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const reason = cleanReason(body.reason);
  if (!reason) {
    return NextResponse.json({ error: "Write a reason. The tutor is emailed it." }, { status: 400 });
  }

  const { data: result, error } = await supabase.rpc("admin_remove_managed_tutor", {
    p_tutor_id: body.tutorId,
    p_reason: reason,
  });
  if (error) return adminRpcErrorResponse(error, "Could not remove this tutor from management, please try again.");

  const admin = createSupabaseAdminClient();
  if (admin) await removeStagedFiles(admin, Array.isArray(result?.staged) ? result.staged : []);

  const origin = originOf(request);
  await notifyUser(admin, body.tutorId, {
    type: "managed_tutor_removed",
    title: "We've stopped setting up your profile",
    body: reason,
    email: {
      subject: "MatchTutor has stopped setting up your profile",
      html: managedTutorRemovedEmail({ name: result?.name, reason, profileUrl: `${origin}/profile` }),
    },
  });
  return NextResponse.json({ ok: true });
}
