// ============================================================================
// Tutor bookings (0090): the only path to booking data.
// ----------------------------------------------------------------------------
// No booking table has a client policy, so everything here is an RPC. The
// student reads take the SERVICE-ROLE client (the token in the URL is the
// authorization, checked in SQL); getMySchedule takes the tutor's own client.
// ============================================================================

const TOKEN = /^[0-9a-f]{32}$/;

export function isBookingToken(token) {
  return typeof token === "string" && TOKEN.test(token);
}

/** The tutor's booking page, or null for a wrong, reset or disabled link. */
export async function getBookingPage(admin, linkToken) {
  if (!admin || !isBookingToken(linkToken)) return null;
  const { data, error } = await admin.rpc("get_booking_page", { p_link_token: linkToken });
  if (error) throw new Error(`get_booking_page: ${error.message}`);
  return data ?? null;
}

/** One booking as its student sees it, or null. */
export async function getLessonPage(admin, lessonToken) {
  if (!admin || !isBookingToken(lessonToken)) return null;
  const { data, error } = await admin.rpc("get_lesson_page", { p_lesson_token: lessonToken });
  if (error) throw new Error(`get_lesson_page: ${error.message}`);
  return data ?? null;
}

/** A tutor's accepted lessons for their calendar app (0093), or null. */
export async function getCalendarFeed(admin, calendarToken) {
  if (!admin || !isBookingToken(calendarToken)) return null;
  const { data, error } = await admin.rpc("get_calendar_feed", { p_token: calendarToken });
  if (error) throw new Error(`get_calendar_feed: ${error.message}`);
  return data ?? null;
}

/** Everything /schedule shows; `from` / `to` (ISO) bound the calendar lessons. */
export async function getMySchedule(supabase, from, to) {
  const { data, error } = await supabase.rpc("get_my_schedule", { p_from: from, p_to: to });
  if (error) throw error;
  return data;
}
