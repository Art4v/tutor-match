import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Daily Vercel Cron job (vercel.json), authorised like /api/cron/unread-reminders.
// run_booking_upkeep (0090) extends weekly lessons and clears old requests. It
// emails nobody.
export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY unset." }, { status: 500 });

  const { data: upkeep, error } = await admin.rpc("run_booking_upkeep");
  if (error) {
    console.error("[cron/bookings] upkeep failed:", error);
    return NextResponse.json({ error: "Upkeep failed." }, { status: 500 });
  }

  return NextResponse.json({ upkeep });
}
