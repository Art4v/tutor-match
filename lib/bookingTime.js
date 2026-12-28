// ============================================================================
// Tutor bookings (0090): pure time, hours and money helpers.
// ----------------------------------------------------------------------------
// No @/ imports, so plain `node --test` can load it (tests/booking.test.mjs),
// and no client- or server-only dependency, so both sides share it.
//
// Two kinds of value, kept apart on purpose:
//   * an INSTANT is an ISO timestamp (what the database stores per lesson)
//   * a LOCAL time is { date: "YYYY-MM-DD", minutes } in a named zone (what a
//     tutor's hours and the week grid are made of)
// Intl only ever resolves the zone. Names of days and months come from tables,
// because locale output differs between Node and browsers and breaks hydration.
// ============================================================================

export const STEP = 30; // minutes per grid row
export const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Must match the CHECK on booking_settings.timezone.
export const BOOKING_ZONES = [
  { id: "Australia/Sydney", label: "Sydney, Canberra" },
  { id: "Australia/Melbourne", label: "Melbourne" },
  { id: "Australia/Hobart", label: "Hobart" },
  { id: "Australia/Brisbane", label: "Brisbane" },
  { id: "Australia/Adelaide", label: "Adelaide" },
  { id: "Australia/Darwin", label: "Darwin" },
  { id: "Australia/Perth", label: "Perth" },
];

const STATE_ZONES = {
  VIC: "Australia/Melbourne",
  TAS: "Australia/Hobart",
  QLD: "Australia/Brisbane",
  SA: "Australia/Adelaide",
  NT: "Australia/Darwin",
  WA: "Australia/Perth",
};

export function zoneForState(code) {
  return STATE_ZONES[code] ?? "Australia/Sydney";
}

/** "Australia/Perth" -> "Perth"; any other zone falls back to its city part. */
export function zoneCity(zone) {
  return String(zone).split("/").pop().replace(/_/g, " ");
}

// ── Dates ("YYYY-MM-DD") ────────────────────────────────────────────────────

const pad = (n) => String(n).padStart(2, "0");
const utc = (date) => new Date(`${date}T00:00:00Z`);

export function addDays(date, n) {
  const d = utc(date);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Mon = 0 … Sun = 6, the index weekly_hours uses. */
export function weekday(date) {
  return (utc(date).getUTCDay() + 6) % 7;
}

export function mondayOf(date) {
  return addDays(date, -weekday(date));
}

/** "5 Jan", with the year when asked ("5 Jan 2027"). */
export function formatDate(date, { year = false } = {}) {
  const [y, m, d] = date.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}${year ? ` ${y}` : ""}`;
}

/** "Tue 5 Jan" */
export function formatDay(date) {
  return `${DAY_NAMES[weekday(date)]} ${formatDate(date)}`;
}

/** 990 -> "4:30 pm". 1440 (end of day) reads "12:00 am". */
export function formatMinutes(min) {
  const h = Math.floor(min / 60) % 24;
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(min % 60)} ${h < 12 ? "am" : "pm"}`;
}

/** 990 -> "16:30", the form Postgres takes. */
export function toClock(min) {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}

export function formatDuration(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  const hours = h ? `${h} ${h === 1 ? "hour" : "hours"}` : "";
  return [hours, m ? `${m} min` : ""].filter(Boolean).join(" ");
}

// ── Zones ───────────────────────────────────────────────────────────────────

const formatters = new Map();
function partsIn(zone, ms) {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    });
    formatters.set(zone, f);
  }
  return Object.fromEntries(f.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
}

/** Instant -> { date, minutes } as a clock in `zone` shows it. */
export function toLocal(instant, zone) {
  const p = partsIn(zone, new Date(instant).getTime());
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

/** { date, minutes } in `zone` -> Date. Two passes settle a daylight saving change. */
export function toInstant(date, minutes, zone) {
  const wanted = utc(date).getTime() + minutes * 60000;
  let guess = wanted;
  for (let i = 0; i < 2; i++) {
    const seen = toLocal(guess, zone);
    guess += wanted - (utc(seen.date).getTime() + seen.minutes * 60000);
  }
  return new Date(guess);
}

/** "Tue 5 Jan, 4:00 pm to 5:00 pm" in `zone`. */
export function formatLesson(startsAt, endsAt, zone) {
  const s = toLocal(startsAt, zone);
  const when = `${formatDay(s.date)}, ${formatMinutes(s.minutes)}`;
  return endsAt ? `${when} to ${formatMinutes(toLocal(endsAt, zone).minutes)}` : when;
}

/** Whether two zones show different clocks at that instant. */
export function zonesDiffer(instant, a, b) {
  const x = toLocal(instant, a);
  const y = toLocal(instant, b);
  return x.date !== y.date || x.minutes !== y.minutes;
}

// ── Weekly hours: [{ d, s, e }] ─────────────────────────────────────────────

/** Is the 30-minute step starting at `min` inside the hours for weekday `d`? */
export function isOpen(hours, d, min) {
  return hours.some((h) => h.d === d && h.s <= min && h.e >= min + STEP);
}

/** Turn a rectangle of days (d1..d2) and minutes (s..e) on or off, re-merged. */
export function paintHours(hours, { d1, d2, s, e, on }) {
  const out = [];
  for (let d = 0; d < 7; d++) {
    let run = null;
    for (let min = 0; min < 1440; min += STEP) {
      const inside = d >= d1 && d <= d2 && min >= s && min < e;
      const open = inside ? on : isOpen(hours, d, min);
      if (open && !run) run = { d, s: min, e: min + STEP };
      else if (open) run.e = min + STEP;
      else if (run) {
        out.push(run);
        run = null;
      }
    }
    if (run) out.push(run);
  }
  return out;
}

/** The profile's 24×7 availability grid (lib/availability.js) -> weekly hours. */
export function hoursFromProfileGrid(grid) {
  let hours = [];
  if (!Array.isArray(grid)) return hours;
  for (let d = 0; d < 7; d++) {
    for (let h = 0; h < 24; h++) {
      if (grid[h]?.[d]) hours.push({ d, s: h * 60, e: h * 60 + 60 });
    }
  }
  return paintHours(hours, { d1: 0, d2: -1, s: 0, e: 0, on: false });
}

// ── Money ───────────────────────────────────────────────────────────────────

/** 7050 -> "$70.50", 7000 -> "$70" */
export function formatMoney(cents) {
  const whole = cents % 100 === 0;
  return `$${(cents / 100).toFixed(whole ? 0 : 2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}

/** "70.50" -> 7050; "" -> null; anything else -> undefined (invalid). */
export function parseMoney(text) {
  const t = String(text ?? "").replace(/[$,\s]/g, "");
  if (t === "") return null;
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(t)) return undefined;
  const cents = Math.round(Number(t) * 100);
  return cents <= 1000000 ? cents : undefined;
}

/** What a lesson costs at the tutor's hourly rate, or null without a rate. */
export function suggestedCents(rate, durationMin) {
  return rate ? Math.round((rate * 100 * durationMin) / 60) : null;
}
