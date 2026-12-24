import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isAccountEnabled } from "@/lib/supabase/account";
import { emailAdmins } from "@/lib/admin/alerts";
import { adminManagedOptOutEmail } from "@/lib/email/send";
import { adminPaths } from "@/lib/admin/urls";
import { originOf, revalidateIndexable } from "@/lib/admin/route";
import { removeStagedFiles, sweepInviteMaterials } from "@/lib/supabase/storage";

export const runtime = "nodejs";

// POST (no body). A tutor in managed setup (0076, 0081, 0086) takes their
// profile back before it is published. The RPC does the state change
// (verification to none, the setup row and so their note deleted). Their
// private files and links in the 0079 store are KEPT: they become their own
// supporting documents for a later verification request (by decision, 0086).
// Until 0087 the RPC also deletes any leftover 0076 signup-materials rows and
// returns their paths, which only the service role can remove.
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

  const { data, error } = await supabase.rpc("opt_out_of_management");
  if (error) {
    if (error.hint === "not_managed") return NextResponse.json({ status: "not_managed" });
    console.error("[opt-out] rpc failed:", error);
    return NextResponse.json({ error: "Couldn't update this. Please try again." }, { status: 500 });
  }

  const admin = createSupabaseAdminClient();
  if (admin) {
    // Leftover 0076 signup files only (a no-op once the migration script has
    // run): the whole old folder, since some were never registered.
    await sweepInviteMaterials(admin, user.id, { extra: Array.isArray(data?.materials) ? data.materials : [] });
    await removeStagedFiles(admin, Array.isArray(data?.staged) ? data.staged : []);
  }

  const { data: me } = await supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle();
  const origin = originOf(request);
  await emailAdmins({
    subject: "A tutor stopped admin management",
    html: adminManagedOptOutEmail({ tutorName: me?.full_name, userUrl: `${origin}${adminPaths.user(user.id)}` }),
  });

  // Verification was removed, so the machine-facing lists may have changed.
  revalidateIndexable(revalidatePath);
  return NextResponse.json({ status: "opted_out" });
}
