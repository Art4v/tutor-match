import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isAccountEnabled } from "@/lib/supabase/account";
import { emailAdmins } from "@/lib/admin/alerts";
import { adminManagedDocumentsSentEmail, adminManagedNoteEmail } from "@/lib/email/send";
import { adminPaths } from "@/lib/admin/urls";
import { originOf } from "@/lib/admin/route";

export const runtime = "nodejs";

// POST { note? } from /quick-join/details: Continue or Skip. Since 0086 the
// tutor's files and links are saved into their private supporting documents
// (0079) the moment they add them, so this only records the optional note and
// that the step is done (finish_quick_join_details). The admins get one email:
// "documents sent" when anything is attached (with the note), else a note email
// when the note changed, else nothing.
export async function POST(request) {
  const supabase = createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  if (!(await isAccountEnabled(supabase, user.id))) {
    return NextResponse.json({ error: "Your account is disabled." }, { status: 403 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const note = typeof body?.note === "string" ? body.note.trim() : "";

  const { data, error } = await supabase.rpc("finish_quick_join_details", { p_note: note || null });
  if (error) {
    if (error.hint === "not_managed") return NextResponse.json({ status: "not_managed" });
    const status = error.code === "22023" ? 400 : error.code === "42501" ? 403 : 500;
    if (status === 500) console.error("[join] finish details failed:", error);
    return NextResponse.json(
      { error: status === 500 ? "Could not save. Please try again." : error.message },
      { status }
    );
  }

  const { data: saved } = await supabase.rpc("list_my_verification_documents");
  const files = (saved ?? []).filter((d) => d.kind !== "link").length;
  const links = (saved ?? []).filter((d) => d.kind === "link").length;
  const reviewUrl = `${originOf(request)}${adminPaths.managedTutor(user.id)}`;

  if (files + links > 0) {
    const { data: sent } = await supabase.rpc("notify_managed_documents_sent");
    await emailAdmins({
      subject: "A tutor sent us documents",
      html: adminManagedDocumentsSentEmail({
        tutorName: sent?.name,
        summary: [
          files ? `${files} ${files === 1 ? "file" : "files"}` : null,
          links ? `${links} ${links === 1 ? "link" : "links"}` : null,
        ]
          .filter(Boolean)
          .join(" and "),
        note: note || null,
        reviewUrl,
      }),
    });
  } else if (data?.changed) {
    const { data: me } = await supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle();
    await emailAdmins({
      subject: "A tutor left a note on their managed profile",
      html: adminManagedNoteEmail({ tutorName: me?.full_name, note: data.note, reviewUrl }),
    });
  }
  return NextResponse.json({ status: "done" });
}
