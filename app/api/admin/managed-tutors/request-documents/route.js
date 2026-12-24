import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { notifyUser } from "@/lib/notifications";
import { managedDocumentsRequestedEmail } from "@/lib/email/send";
import { requireAdminRequest, readJson, cleanReason, adminRpcErrorResponse, originOf } from "@/lib/admin/route";
import { isUuid } from "../shared";

export const runtime = "nodejs";

// POST { tutorId, reason } (0086). Ask a managed tutor for more documentation.
// `reason` is the message they see (required, 500 characters). The tutor adds
// files or links to their private supporting documents from their profile at
// any time; this only tells them what is wanted. It never blocks Publish.
export async function POST(request) {
  const gate = await requireAdminRequest();
  if (gate.res) return gate.res;
  const { supabase } = gate;

  const body = await readJson(request);
  if (!isUuid(body?.tutorId)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const message = cleanReason(body.reason);
  if (!message) {
    return NextResponse.json({ error: "Write a message telling the tutor what to send." }, { status: 400 });
  }

  const { data: result, error } = await supabase.rpc("admin_request_managed_documents", {
    p_tutor_id: body.tutorId,
    p_message: message,
  });
  if (error) return adminRpcErrorResponse(error, "Could not send the request, please try again.");

  const origin = originOf(request);
  await notifyUser(createSupabaseAdminClient(), body.tutorId, {
    type: "managed_documents_requested",
    title: "We need a few more documents",
    body: message,
    email: {
      subject: "MatchTutor needs a few more documents from you",
      html: managedDocumentsRequestedEmail({ name: result?.name, message, profileUrl: `${origin}/profile` }),
    },
  });
  return NextResponse.json({ ok: true });
}
