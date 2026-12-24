import { NextResponse } from "next/server";
import { emailAdmins } from "@/lib/admin/alerts";
import { adminManagedDocumentsSentEmail } from "@/lib/email/send";
import { adminPaths } from "@/lib/admin/urls";
import { originOf } from "@/lib/admin/route";
import { requireTutorRequest, setupRpcErrorResponse } from "../shared";

export const runtime = "nodejs";

// POST (no body) (0086). A managed tutor's "Send to the team": they have added
// the files or links they want us to see (each one is saved the moment it is
// added, so nothing is sent here). Stamps notify_managed_documents_sent and
// alerts the admins. Refused while nothing is saved, so the button cannot be
// used to email the admins for nothing; rate limited like the note.
export async function POST(request) {
  const gate = await requireTutorRequest("managed-docs-sent");
  if (gate.res) return gate.res;
  const { supabase, user } = gate;

  const { data: saved, error: listErr } = await supabase.rpc("list_my_verification_documents");
  if (listErr) return setupRpcErrorResponse(listErr, "Could not send. Please try again.");
  const files = (saved ?? []).filter((d) => d.kind !== "link").length;
  const links = (saved ?? []).filter((d) => d.kind === "link").length;
  if (files + links === 0) {
    return NextResponse.json({ error: "Add a file or link first." }, { status: 400 });
  }

  const { data, error } = await supabase.rpc("notify_managed_documents_sent");
  if (error) return setupRpcErrorResponse(error, "Could not send. Please try again.");

  const { data: setup } = await supabase.rpc("get_my_managed_setup");
  const summary = [
    files ? `${files} ${files === 1 ? "file" : "files"}` : null,
    links ? `${links} ${links === 1 ? "link" : "links"}` : null,
  ]
    .filter(Boolean)
    .join(" and ");

  await emailAdmins({
    subject: data?.answers_request ? "A tutor sent the documents you asked for" : "A tutor sent us documents",
    html: adminManagedDocumentsSentEmail({
      tutorName: data?.name,
      summary,
      answersRequest: !!data?.answers_request,
      note: setup?.tutor_note ?? null,
      reviewUrl: `${originOf(request)}${adminPaths.managedTutor(user.id)}`,
    }),
  });
  return NextResponse.json({ ok: true, sentAt: new Date().toISOString() });
}
