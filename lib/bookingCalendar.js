// ============================================================================
// Calendar export for booked lessons (0090): a Google Calendar link and an
// iCalendar (.ics) file. Pure, no @/ imports (tests/booking.test.mjs).
// ----------------------------------------------------------------------------
// A single lesson is a one-way copy, by decision: if it is cancelled later it
// stays in the calendar it was added to, which is why the lesson page tells
// people to remove it. A tutor's whole schedule (0093) is a link that calendar
// apps fetch again by themselves, so that one does keep up.
// Times are written in UTC, so every calendar shows them in its own zone.
// ============================================================================

/** "2027-01-05T05:00:00.000Z" -> "20270105T050000Z" */
function stamp(instant) {
  return new Date(instant).toISOString().replace(/[-:]|\.\d{3}/g, "");
}

export function googleCalendarUrl({ title, startsAt, endsAt, details = "" }) {
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${stamp(startsAt)}/${stamp(endsAt)}`,
    details,
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}

function escapeText(s) {
  return String(s).replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
}

// RFC 5545: lines over 75 octets continue on the next line after a space.
function fold(line) {
  const enc = new TextEncoder();
  const out = [];
  let cur = "";
  for (const ch of line) {
    if (enc.encode(cur + ch).length > 73) {
      out.push(cur);
      cur = "";
    }
    cur += ch;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/** Every way to use a tutor's private calendar link (0093). */
export function calendarFeedLinks(origin, token) {
  const feed = `${origin}/calendar/${token}/lessons.ics`;
  const webcal = feed.replace(/^https?:/, "webcal:"); // opens "subscribe", not a download
  return {
    feed,
    apple: webcal,
    google: `https://calendar.google.com/calendar/r?${new URLSearchParams({ cid: webcal })}`,
    download: `${feed}?download=1`,
  };
}

/**
 * @param events [{ id, title, startsAt, endsAt, details? }]
 * @param name  names the calendar and asks apps to refresh it hourly; for a
 *              link people subscribe to, not a single lesson.
 */
export function buildIcs(events, { name, now = new Date() } = {}) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MatchTutor//Lessons//EN", "CALSCALE:GREGORIAN"];
  if (name) {
    lines.push("METHOD:PUBLISH", `X-WR-CALNAME:${escapeText(name)}`, "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H");
  }
  for (const e of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.id}@matchtutor.com.au`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART:${stamp(e.startsAt)}`,
      `DTEND:${stamp(e.endsAt)}`,
      `SUMMARY:${escapeText(e.title)}`
    );
    if (e.details) lines.push(`DESCRIPTION:${escapeText(e.details)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
