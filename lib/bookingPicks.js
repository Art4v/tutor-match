import { weekday } from "./bookingTime.js";

// The lessons a student has chosen but not sent yet (0091). A pick is
// { date, s, e, weekly }, with s and e in minutes from midnight.

export const MAX_PICKS = 10;

/** Sorted, with picks that touch or overlap on one day joined into one. */
export function joinPicks(picks) {
  const out = [];
  for (const p of [...picks].sort((a, b) => (a.date === b.date ? a.s - b.s : a.date < b.date ? -1 : 1))) {
    const last = out[out.length - 1];
    if (last && last.date === p.date && p.s <= last.e) {
      out[out.length - 1] = { ...last, e: Math.max(last.e, p.e), weekly: last.weekly || p.weekly };
    } else out.push(p);
  }
  return out;
}

/** The first pick that an earlier weekly pick already covers, as { pick, weekly }, or null. */
export function weeklyClash(picks) {
  for (const weekly of picks) {
    if (!weekly.weekly) continue;
    const pick = picks.find((p) => p.date > weekly.date && weekday(p.date) === weekday(weekly.date) && p.s < weekly.e && p.e > weekly.s);
    if (pick) return { pick, weekly };
  }
  return null;
}
