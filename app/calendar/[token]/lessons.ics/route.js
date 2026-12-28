import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getCalendarFeed } from "@/lib/supabase/bookings";
import { buildIcs } from "@/lib/bookingCalendar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A tutor's whole schedule (0093). Calendar apps subscribe to this URL and fetch
// it again by themselves, with no session: the token is the authorization.
// ?download=1 saves the same file as a one-time copy.
//
// Do NOT list /calendar/ in app/robots.js: Google Calendar can refuse to
// subscribe to a URL that robots.txt blocks. The noindex header is what keeps
// it out of search. No lessons is still a 200, or a new tutor's subscription
// would fail.
export async function GET(request, { params }) {
  const feed = await getCalendarFeed(createSupabaseAdminClient(), params.token);
  if (!feed) return new Response("Not found", { status: 404, headers: { "X-Robots-Tag": "noindex" } });

  const events = feed.lessons.map((l) => ({
    id: l.id, title: `Lesson with ${l.name}`, startsAt: l.starts_at, endsAt: l.ends_at,
  }));
  const download = new URL(request.url).searchParams.has("download");
  return new Response(buildIcs(events, { name: "MatchTutor lessons" }), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="matchtutor-schedule.ics"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
