// ============================================================================
// Calendar export for booked lessons (0090): a Google Calendar link and an
// iCalendar (.ics) file. Pure, no @/ imports (tests/booking.test.mjs).
// ----------------------------------------------------------------------------
// A one-way copy, by decision: a lesson cancelled later stays in the calendar
// it was added to, which is why the lesson page tells people to remove it.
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

/** @param events [{ id, title, startsAt, endsAt, details? }] */
export function buildIcs(events, now = new Date()) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MatchTutor//Lessons//EN", "CALSCALE:GREGORIAN"];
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
