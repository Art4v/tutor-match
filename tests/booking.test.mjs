import { test } from "node:test";
import assert from "node:assert/strict";
import * as t from "../lib/bookingTime.js";
import { joinPicks, weeklyClash } from "../lib/bookingPicks.js";
import { buildIcs, calendarFeedLinks, googleCalendarUrl } from "../lib/bookingCalendar.js";

test("local times survive daylight saving in both directions", () => {
  // Sydney: UTC+11 in January, UTC+10 in July.
  assert.equal(t.toInstant("2027-01-05", 960, "Australia/Sydney").toISOString(), "2027-01-05T05:00:00.000Z");
  assert.equal(t.toInstant("2027-07-06", 960, "Australia/Sydney").toISOString(), "2027-07-06T06:00:00.000Z");
  // The morning the clocks change (4 Apr and 3 Oct 2027).
  assert.equal(t.toInstant("2027-04-04", 540, "Australia/Sydney").toISOString(), "2027-04-03T23:00:00.000Z");
  assert.equal(t.toInstant("2027-10-03", 540, "Australia/Sydney").toISOString(), "2027-10-02T22:00:00.000Z");
  assert.deepEqual(t.toLocal("2027-01-05T05:00:00Z", "Australia/Perth"), { date: "2027-01-05", minutes: 780 });
  assert.deepEqual(t.toLocal("2027-01-04T13:00:00Z", "Australia/Sydney"), { date: "2027-01-05", minutes: 0 });
});

test("zones", () => {
  assert.equal(t.zoneForState("WA"), "Australia/Perth");
  assert.equal(t.zoneForState(null), "Australia/Sydney");
  assert.equal(t.zonesDiffer("2027-01-05T05:00:00Z", "Australia/Sydney", "Australia/Melbourne"), false);
  assert.equal(t.zonesDiffer("2027-01-05T05:00:00Z", "Australia/Sydney", "Australia/Brisbane"), true);
  assert.equal(t.zonesDiffer("2027-07-05T05:00:00Z", "Australia/Sydney", "Australia/Brisbane"), false);
});

test("dates and labels", () => {
  assert.equal(t.weekday("2027-01-04"), 0);
  assert.equal(t.mondayOf("2027-01-10"), "2027-01-04");
  assert.equal(t.addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(t.formatMinutes(0), "12:00 am");
  assert.equal(t.formatMinutes(750), "12:30 pm");
  assert.equal(t.formatDuration(90), "1 hour 30 min");
  assert.equal(
    t.formatLesson("2027-01-05T05:00:00Z", "2027-01-05T06:30:00Z", "Australia/Sydney"),
    "Tue 5 Jan, 4:00 pm to 5:30 pm"
  );
});

test("painting hours adds, removes and merges", () => {
  let h = t.paintHours([], { d1: 0, d2: 1, s: 540, e: 600, on: true });
  assert.deepEqual(h, [{ d: 0, s: 540, e: 600 }, { d: 1, s: 540, e: 600 }]);
  h = t.paintHours(h, { d1: 0, d2: 0, s: 600, e: 720, on: true });
  assert.deepEqual(h[0], { d: 0, s: 540, e: 720 });
  h = t.paintHours(h, { d1: 0, d2: 0, s: 600, e: 630, on: false });
  assert.deepEqual(h.filter((x) => x.d === 0), [{ d: 0, s: 540, e: 600 }, { d: 0, s: 630, e: 720 }]);
  assert.equal(t.isOpen(h, 0, 600), false);
});

test("the profile grid becomes merged hours", () => {
  const grid = Array.from({ length: 24 }, () => Array(7).fill(0));
  grid[16][2] = 1;
  grid[17][2] = 2;
  grid[23][6] = 1;
  assert.deepEqual(t.hoursFromProfileGrid(grid), [{ d: 2, s: 960, e: 1080 }, { d: 6, s: 1380, e: 1440 }]);
  assert.deepEqual(t.hoursFromProfileGrid(null), []);
});

test("money", () => {
  assert.equal(t.formatMoney(7000), "$70");
  assert.equal(t.formatMoney(123450), "$1,234.50");
  assert.equal(t.parseMoney("$70.50"), 7050);
  assert.equal(t.parseMoney(""), null);
  assert.equal(t.parseMoney("abc"), undefined);
  assert.equal(t.parseMoney("-5"), undefined);
  assert.equal(t.suggestedCents(70, 90), 10500);
  assert.equal(t.suggestedCents(null, 90), null);
});

test("calendar export", () => {
  const e = { id: "x", title: "Lesson, with; Ann\nB", startsAt: "2027-01-05T05:00:00Z", endsAt: "2027-01-05T06:00:00Z", details: "é".repeat(80) };
  const ics = buildIcs([e]);
  assert.match(ics, /DTSTART:20270105T050000Z\r\n/);
  assert.match(ics, /SUMMARY:Lesson\\, with\\; Ann\\nB\r\n/);
  for (const line of ics.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75);
  const url = new URL(googleCalendarUrl(e));
  assert.equal(url.searchParams.get("dates"), "20270105T050000Z/20270105T060000Z");
});

test("whole schedule export", () => {
  const now = new Date("2027-01-01T00:00:00Z");
  const e = { id: "x", title: "Lesson with Ann", startsAt: "2027-01-05T05:00:00Z", endsAt: "2027-01-05T06:00:00Z" };
  const feed = buildIcs([e], { name: "MatchTutor lessons", now });
  assert.match(feed, /METHOD:PUBLISH\r\nX-WR-CALNAME:MatchTutor lessons\r\nREFRESH-INTERVAL;VALUE=DURATION:PT1H\r\n/);
  assert.match(feed, /UID:x@matchtutor\.com\.au\r\nDTSTAMP:20270101T000000Z\r\n/);
  assert.doesNotMatch(buildIcs([e]), /METHOD|X-WR|REFRESH|TTL/);

  const empty = buildIcs([], { name: "MatchTutor lessons" });
  assert.ok(empty.startsWith("BEGIN:VCALENDAR\r\n") && empty.endsWith("END:VCALENDAR\r\n"));
  assert.doesNotMatch(empty, /VEVENT/);

  const links = calendarFeedLinks("https://www.matchtutor.com.au", "abc");
  assert.equal(links.feed, "https://www.matchtutor.com.au/calendar/abc/lessons.ics");
  assert.equal(links.apple, "webcal://www.matchtutor.com.au/calendar/abc/lessons.ics");
  assert.equal(new URL(links.google).searchParams.get("cid"), links.apple);
  assert.equal(links.download, `${links.feed}?download=1`);
});

test("chosen lessons join only when they touch on the same day", () => {
  const a = { date: "2027-01-05", s: 960, e: 1020, weekly: false };
  const touching = { date: "2027-01-05", s: 1020, e: 1080, weekly: true };
  const later = { date: "2027-01-05", s: 1140, e: 1200, weekly: false };
  const otherDay = { date: "2027-01-06", s: 1020, e: 1080, weekly: false };
  assert.deepEqual(joinPicks([otherDay, later, touching, a]), [{ ...a, e: 1080, weekly: true }, later, otherDay]);
  assert.deepEqual(joinPicks([{ ...a, e: 1200 }, touching]), [{ ...a, e: 1200, weekly: true }]);
});

test("a weekly lesson clashes with a later choice it already covers", () => {
  const weekly = { date: "2027-01-05", s: 960, e: 1020, weekly: true };
  const covered = { date: "2027-01-12", s: 990, e: 1050, weekly: false };
  assert.deepEqual(weeklyClash([weekly, covered]), { pick: covered, weekly });
  assert.equal(weeklyClash([weekly, { ...covered, s: 1020 }]), null);
  assert.equal(weeklyClash([weekly, { ...covered, date: "2027-01-13" }]), null);
  assert.equal(weeklyClash([{ ...weekly, date: "2027-01-19" }, covered]), null);
});
