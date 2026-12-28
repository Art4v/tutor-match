import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLessonPage, isBookingToken } from "@/lib/supabase/bookings";
import { notifyUser } from "@/lib/notifications";
import { bookingCancelledEmail } from "@/lib/email/send";
import { formatLesson } from "@/lib/bookingTime";
import { absUrl } from "@/lib/site";
import { bookingErrorResponse } from "../shared";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// POST { token, lessonId? }: the student cancels one lesson, or (no lessonId)
// withdraws the request / ends the weekly booking. The lesson link is the
// authorization; the notice cutoff is enforced in SQL.
export async function POST(request) {
  const body = await request.json().catch(() => null);
  const { token, lessonId = null } = body ?? {};
  if (!isBookingToken(token) || (lessonId !== null && !UUID.test(lessonId))) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "Booking is not available right now." }, { status: 503 });

  const { data, error } = await admin.rpc("cancel_booking_as_student", {
    p_lesson_token: token,
    p_lesson_id: lessonId,
  });
  if (error) return bookingErrorResponse(error, "book/cancel");
  const lesson = await getLessonPage(admin, token).catch(() => null);
  if (!data.applied) return NextResponse.json({ ok: true, alreadyDone: true, lesson });

  const when = data.starts_at ? formatLesson(data.starts_at, null, data.timezone) : null;
  const title = {
    withdrawn: `${data.name} withdrew a lesson request`,
    ended: `${data.name} ended their weekly lessons`,
    cancelled: `${data.name} cancelled a lesson`,
  }[data.kind];
  const detail =
    data.kind === "ended"
      ? data.kept > 0
        ? `${data.kept} ${data.kept === 1 ? "lesson" : "lessons"} inside your notice period ${data.kept === 1 ? "is" : "are"} still booked.`
        : "Their time is free again."
      : when
        ? `${when}. That time is free again.`
        : "That time is free again.";

  await notifyUser(admin, data.tutor_id, {
    type: "booking_cancelled",
    title,
    body: detail,
    email: { subject: title, html: bookingCancelledEmail({ title, detail, ctaUrl: absUrl("/schedule") }) },
  });
  return NextResponse.json({ ok: true, lesson });
}
