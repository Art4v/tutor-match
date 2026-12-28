import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLessonPage } from "@/lib/supabase/bookings";
import { buildIcs } from "@/lib/bookingCalendar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET ?lesson=<id> for one lesson, or every upcoming one without it. ?for=tutor
// titles the events with the student's name instead of the tutor's. A real URL
// rather than a browser-made file, because iPhones only offer "Add to
// Calendar" for a response served as text/calendar.
export async function GET(request, { params }) {
  const page = await getLessonPage(createSupabaseAdminClient(), params.token);
  const q = new URL(request.url).searchParams;
  const only = q.get("lesson");
  const lessons = (page?.lessons ?? []).filter((l) => l.status === "scheduled" && (!only || l.id === only));
  if (!lessons.length) return new Response("Not found", { status: 404 });

  const title = q.get("for") === "tutor" ? `Lesson with ${page.name}` : `Tutoring with ${page.tutor_name ?? "your tutor"}`;
  const ics = buildIcs(lessons.map((l) => ({ id: l.id, title, startsAt: l.starts_at, endsAt: l.ends_at })));
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="matchtutor-lessons.ics"',
      "Cache-Control": "private, no-store",
    },
  });
}
