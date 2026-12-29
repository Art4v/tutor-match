import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  requireAdminRequest,
  readJson,
  cleanReason,
  adminRpcErrorResponse,
  lastAdminAction,
  originOf,
  revalidateIndexable,
} from "@/lib/admin/route";
import { afterVerified, afterVerificationRemoved } from "../shared";

export const runtime = "nodejs";

// Verify or unverify a tutor directly, from /admin/users/[id], with or without
// a request. POST { tutorId, level: "verified" | "marks" | "none", reason? }.
// admin_set_verification (0094) re-checks the caller, refuses managed and
// centre tutors, and returns { applied: false } when another admin got there
// first. Changing only the seal of a verified tutor is /api/admin/marks/set.
export async function POST(request) {
  const gate = await requireAdminRequest();
  if (gate.res) return gate.res;
  const { supabase } = gate;

  const body = await readJson(request);
  if (!body?.tutorId || !["verified", "marks", "none"].includes(body?.level)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const { data: result, error } = await supabase.rpc("admin_set_verification", {
    p_tutor_id: body.tutorId,
    p_level: body.level,
    p_reason: cleanReason(body.reason),
  });
  if (error) return adminRpcErrorResponse(error, "Could not change the verification, please try again.");

  if (!result?.applied) {
    const decided = await lastAdminAction(supabase, "tutor", body.tutorId, "verification_");
    return NextResponse.json({ ok: true, alreadyDecided: true, status: result?.status ?? null, decided });
  }

  // Both ways change listIndexableTutors (sitemap, llms, /tutors).
  revalidateIndexable(revalidatePath);

  const admin = createSupabaseAdminClient();
  const context = { tutorId: body.tutorId, result, origin: originOf(request) };
  let purgeFailed = false;
  if (body.level === "none") {
    await afterVerificationRemoved(admin, context);
  } else {
    ({ purgeFailed } = await afterVerified(admin, context));
  }

  return NextResponse.json({ ok: true, status: result.status, purgeFailed });
}
