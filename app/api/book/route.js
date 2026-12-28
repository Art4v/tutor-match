import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { clientIp, TOO_MANY_ATTEMPTS } from "@/app/api/join/shared";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getBookingPage, isBookingToken } from "@/lib/supabase/bookings";
import { notifyUser } from "@/lib/notifications";
import { bookingRequestEmail } from "@/lib/email/send";
import { formatLesson } from "@/lib/bookingTime";
import { absUrl } from "@/lib/site";
import { bookingErrorResponse } from "./shared";

export const runtime = "nodejs";

const MAX_LESSONS = 10; // request_bookings (0091) has the same limit

const isLesson = (l) =>
  /^\d{4}-\d{2}-\d{2}$/.test(l?.date ?? "") && /^\d{2}:\d{2}$/.test(l.time ?? "") && Number.isInteger(l.duration);

// POST { link, name, lessons: [{ date, time, duration, weekly }] }: a student
// asks for one or more times, saved all or nothing. No account: the tutor's
// private link is the authorization and request_booking (0090) checks everything
// that matters. The durable per-IP limit counts one attempt per send, consumed
// once the input is well formed and before anything is written.
export async function POST(request) {
  const body = await request.json().catch(() => null);
  const { link, name, lessons } = body ?? {};

  if (
    !isBookingToken(link) ||
    typeof name !== "string" ||
    !Array.isArray(lessons) || !lessons.length || lessons.length > MAX_LESSONS || !lessons.every(isLesson)
  ) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!name.trim() || name.trim().length > 60) {
    return NextResponse.json({ error: "Enter a name of up to 60 characters." }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "Booking is not available right now." }, { status: 503 });

  const ipHash = createHash("sha256").update(clientIp(request)).digest("hex");
  const { data: allowed, error: limitError } = await admin.rpc("consume_booking_attempt", { p_ip_hash: ipHash });
  if (limitError) console.error("[book] rate limit check failed:", limitError);
  if (allowed !== true) return NextResponse.json({ error: TOO_MANY_ATTEMPTS }, { status: 429 });

  const { data, error } = await admin.rpc("request_bookings", {
    p_link_token: link,
    p_name: name,
    p_items: lessons.map((l) => ({ date: l.date, time: l.time, duration: l.duration, weekly: l.weekly === true })),
  });
  if (error) {
    // A time went while they were choosing: send the current calendar back, and
    // which of their choices it was.
    const stale = error.hint === "slot_taken" || error.hint === "bad_time" || error.code === "23P01";
    const page = stale ? await getBookingPage(admin, link).catch(() => null) : null;
    const index = /^\d+$/.test(error.details ?? "") ? Number(error.details) : null;
    return bookingErrorResponse(error, "book", page ? { page, index } : {});
  }

  const times = data.lessons.map(({ starts_at }, i) => {
    const endsAt = new Date(new Date(starts_at).getTime() + lessons[i].duration * 60000).toISOString();
    return `${lessons[i].weekly === true ? "Weekly from " : ""}${formatLesson(starts_at, endsAt, data.timezone)}`;
  });
  const many = times.length > 1;
  await notifyUser(admin, data.tutor_id, {
    type: "booking_request",
    title: `${data.name} asked for ${many ? `${times.length} lessons` : "a lesson"}`,
    body: `${times.join("; ")}. Accept or decline ${many ? "each one" : "it"} in your schedule.`,
    email: {
      subject: `${many ? `${times.length} lesson requests` : "Lesson request"} from ${data.name}`,
      html: bookingRequestEmail({ studentName: data.name, times, ctaUrl: absUrl("/schedule") }),
    },
  });

  return NextResponse.json({ tokens: data.lessons.map((l) => l.token) });
}
