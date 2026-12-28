import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getMySchedule } from "@/lib/supabase/bookings";
import { hoursFromProfileGrid, zoneForState } from "@/lib/bookingTime";
import { ScheduleClient } from "./ScheduleClient";

export const metadata = { title: "Schedule" };
export const dynamic = "force-dynamic";

// The tutor's bookings (0090): calendar, requests, payments, homework, settings.
// Any individual tutor can use it, verified or not, hidden or not.
export default async function SchedulePage() {
  const supabase = createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/schedule");

  const { data: tutor } = await supabase
    .from("tutor_profiles")
    .select("city, availability, partner_id")
    .eq("id", user.id)
    .maybeSingle();
  if (!tutor || tutor.partner_id) redirect("/");

  const now = new Date();
  const span = 9 * 86400000; // the current week in any zone; the client refetches as weeks change
  const data = await getMySchedule(
    supabase,
    new Date(now.getTime() - span).toISOString(),
    new Date(now.getTime() + span).toISOString()
  );

  const h = headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${host}`;

  return (
    <ScheduleClient
      initial={data}
      now={now.toISOString()}
      origin={origin}
      defaults={{ timezone: zoneForState(tutor.city), hours: hoursFromProfileGrid(tutor.availability) }}
    />
  );
}
