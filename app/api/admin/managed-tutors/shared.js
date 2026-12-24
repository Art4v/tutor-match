// Shared by the /api/admin/managed-tutors routes (0076, 0081, 0086; not itself
// a route). The RPCs are the boundary for every database write; this exists
// for the one thing they cannot cover, file uploads, which must land in the
// tutor's folder BEFORE an RPC references them. Hence the managed check here.

import { NextResponse } from "next/server";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v) => typeof v === "string" && UUID_RE.test(v);

/**
 * Is `tutorId` a managed, non-company tutor who is not an admin? Read through
 * the service role. Returns null when it is, else a response to return.
 * Since 0086 an admin may edit a managed profile at any time before Publish,
 * so there is no stage to check.
 */
export async function assertManagedTutor(admin, tutorId) {
  if (!admin) return NextResponse.json({ error: "Server is not configured." }, { status: 503 });
  if (!isUuid(tutorId)) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const { data } = await admin
    .from("tutor_profiles")
    .select("managed_at, partner_id, profile:profiles!inner ( is_admin )")
    .eq("id", tutorId)
    .maybeSingle();
  if (!data?.managed_at || data.partner_id || data.profile?.is_admin) {
    return NextResponse.json({ error: "This tutor is not managed by MatchTutor." }, { status: 403 });
  }
  return null;
}
