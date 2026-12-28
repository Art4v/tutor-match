"use client";
import { useEffect, useMemo, useState } from "react";
import { SelectBox } from "@/components/SelectBox";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Avatar, Button } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { GridKey, WeekGrid } from "@/components/WeekGrid";
import { MAX_PICKS, joinPicks, weeklyClash } from "@/lib/bookingPicks";
import { rememberLessons, rememberedLessons } from "@/lib/rememberedLessons";
import {
  STEP, DAY_NAMES, addDays, formatDate, formatDay, formatDuration, formatLesson, formatMinutes, isOpen, mondayOf,
  toClock, toInstant, toLocal, weekday, zoneCity, zonesDiffer,
} from "@/lib/bookingTime";

const field = "h-10 px-3 text-[15px] text-slate-900 bg-white w-full";
const fieldStyle = { border: "1px solid var(--line-strong)", borderRadius: 8 };

export function BookingClient({ link, page: initialPage, now }) {
  const [page, setPage] = useState(initialPage);
  const router = useRouter();
  const zone = page.timezone;
  const today = toLocal(now, zone).date;
  const hours = page.weekly_hours;
  const daysOff = useMemo(() => new Set(page.days_off), [page.days_off]);
  const busy = useMemo(() => page.busy.map(([s, e]) => [Date.parse(s), Date.parse(e)]), [page.busy]);

  const free = (date, min) => {
    if (date < today || date > page.last_day || daysOff.has(date) || !isOpen(hours, weekday(date), min)) return false;
    const s = toInstant(date, min, zone).getTime();
    return s > Date.parse(now) && !busy.some(([bs, be]) => bs < s + STEP * 60000 && be > s);
  };

  // Open on the first week with a free time.
  const firstWeek = useMemo(() => {
    for (let d = today; d <= page.last_day; d = addDays(d, 1)) {
      for (const h of hours) {
        if (h.d !== weekday(d)) continue;
        for (let m = h.s; m < h.e; m += STEP) if (free(d, m)) return mondayOf(d);
      }
    }
    return mondayOf(today);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, now]);

  const [week, setWeek] = useState(firstWeek);
  const [picks, setPicks] = useState([]); // see lib/bookingPicks.js
  const [sent, setSent] = useState(null); // [{ token, text }] after sending several
  const [name, setName] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const [mine, setMine] = useState([]);
  const [myZone, setMyZone] = useState(null);

  useEffect(() => {
    setMine(rememberedLessons());
    setMyZone(Intl.DateTimeFormat().resolvedOptions().timeZone || null);
  }, []);

  const dates = DAY_NAMES.map((_, i) => addDays(week, i));
  const startMin = hours.length ? Math.floor(Math.min(...hours.map((h) => h.s)) / 60) * 60 : 0;
  const endMin = hours.length ? Math.ceil(Math.max(...hours.map((h) => h.e)) / 60) * 60 : 0;

  const cell = (col, min) => {
    const date = dates[col];
    if (free(date, min)) return "open";
    return isOpen(hours, weekday(date), min) && date >= today && !daysOff.has(date) ? "busy" : "closed";
  };

  const change = (next) => {
    const joined = joinPicks(next);
    setError(joined.length > MAX_PICKS ? `You can request up to ${MAX_PICKS} lessons at a time.` : null);
    if (joined.length <= MAX_PICKS) setPicks(joined);
  };
  const inPicks = (d, m, list = picks) => list.some((p) => p.date === d && m >= p.s && m < p.e);

  const onSelect = ({ c1, s, e }) => {
    const date = dates[c1];
    // One press on a chosen lesson takes it away; a drag from it makes it longer.
    if (e - s === STEP && inPicks(date, s)) return change(picks.filter((p) => !(p.date === date && s >= p.s && s < p.e)));
    change([...picks, { date, s, e, weekly: false }]);
  };

  const steps = [];
  for (let m = startMin; m < endMin; m += STEP) steps.push(m);
  // The first free time that day that isn't already chosen.
  const firstFree = (d, others) => steps.find((m) => free(d, m) && !inPicks(d, m, others)) ?? null;
  const extend = (d, s, want, others = []) => {
    let e = s + STEP;
    while (e < s + want && free(d, e) && !inPicks(d, e, others)) e += STEP;
    return e;
  };
  const openDays = dates.filter((d) => firstFree(d, picks) !== null);
  const addFromList = () => {
    const d = openDays[0];
    const s = firstFree(d, picks);
    change([...picks, { date: d, s, e: extend(d, s, 60, picks), weekly: false }]);
  };

  const clash = weeklyClash(picks);

  const submit = async (e) => {
    e.preventDefault();
    if (clash) return;
    if (!name.trim()) return setError("Enter your name so your tutor knows who is booking.");
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/book", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          link, name,
          lessons: picks.map((p) => ({ date: p.date, time: toClock(p.s), duration: p.e - p.s, weekly: p.weekly })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        // Without an index, never guess which of several choices went.
        const gone = data.page ? picks[data.index ?? (picks.length === 1 ? 0 : -1)] : null;
        if (data.page) setPage(data.page);
        if (gone) setPicks(picks.filter((p) => p !== gone));
        setError(
          gone && picks.length > 1
            ? `${capital(pickText(gone, zone))} is no longer free, so we removed it. Nothing has been sent yet. Check your other choices and send them again.`
            : data.page && !gone
              ? "One of these times is no longer free. Nothing has been sent yet. Check your choices against the calendar."
              : data.error || "Something went wrong. Please try again."
        );
        setSending(false);
        return;
      }
      const done = picks.map((p, i) => ({ token: data.tokens[i], text: pickText(p, zone) }));
      rememberLessons(done.map(({ token, text }) => ({ token, label: `${page.tutor_name ?? "Your tutor"}, ${text}` })));
      if (done.length === 1) return router.push(`/lesson/${done[0].token}`);
      setSent(done);
      window.scrollTo(0, 0);
    } catch {
      setError("We couldn't reach MatchTutor. Check your connection and try again.");
      setSending(false);
    }
  };

  if (sent) return <Sent lessons={sent} tutorName={page.tutor_name} />;

  return (
    <main className="max-w-[960px] mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <header className="flex items-center gap-4">
        <span className="shrink-0"><Avatar tutor={{ avatarImg: page.avatar_url, avatarBg: "var(--accent-soft)" }} size={56} /></span>
        <div>
          <h1 className="text-[26px] sm:text-[32px] leading-tight" style={{ color: "var(--ink-graphite)", fontWeight: 300, letterSpacing: "-0.02em" }}>
            Book a lesson with {page.tutor_name ?? "your tutor"}
          </h1>
          <p className="text-[14px] text-slate-600 mt-1">No account needed. Pick one or more times, add your name, and your tutor will confirm.</p>
        </div>
      </header>

      {mine.length > 0 && (
        <div className="mt-6 py-3 border-y text-[14px]" style={{ borderColor: "var(--paper-line)" }}>
          <span className="text-slate-600">Booked on this device: </span>
          {mine.map((l, i) => (
            <span key={l.token}>
              {i > 0 && " · "}
              <Link href={`/lesson/${l.token}`} className="accent-link">{l.label}</Link>
            </span>
          ))}
        </div>
      )}

      {!hours.length ? (
        <p className="mt-10 text-[15px] text-slate-600">This tutor hasn&apos;t added any times yet. Ask them when they&apos;re free.</p>
      ) : (
        <>
          <div className="mt-8 flex items-center justify-between gap-3">
            <div className="flex items-center gap-1">
              <NavArrow dir="left" disabled={week <= mondayOf(today)} onClick={() => { setWeek(addDays(week, -7)); }} />
              <NavArrow dir="right" disabled={addDays(week, 7) > page.last_day} onClick={() => { setWeek(addDays(week, 7)); }} />
              <span className="ml-1 text-[15px] font-medium" style={{ color: "var(--ink-graphite)" }}>
                {formatDate(week)} to {formatDate(addDays(week, 6), { year: true })}
              </span>
            </div>
            <span className="text-[12.5px] text-right" style={{ color: "var(--sage)" }}>{zoneCity(zone)} time</span>
          </div>
          <p className="mt-3 mb-4 text-[13.5px] text-slate-600">
            Drag down the free times to choose a lesson, and drag again to add more. Click a chosen lesson to remove it. On a phone,
            tap the start, then the end.
          </p>
          <WeekGrid
            columns={dates.map((d, i) => ({ key: d, label: DAY_NAMES[i], sub: formatDate(d) }))}
            startMin={startMin}
            endMin={endMin}
            cell={cell}
            selections={picks.filter((p) => dates.includes(p.date)).map((p) => ({ c1: weekday(p.date), c2: weekday(p.date), s: p.s, e: p.e }))}
            onSelect={onSelect}
          />
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[12.5px] text-slate-600">
            <GridKey fill="var(--accent-soft)" icon="check">Free</GridKey>
            <GridKey fill="var(--accent-line)" icon="x">Taken</GridKey>
            <GridKey fill="var(--accent)">Your choice</GridKey>
          </div>

          {!picks.length && openDays.length > 0 && (
            <div className="mt-6">
              <Button variant="outline" onClick={addFromList}>Choose from a list instead</Button>
            </div>
          )}
          {!picks.length && openDays.length === 0 && <p className="mt-6 text-[14px] text-slate-600">No free times this week. Try the next one.</p>}
          {!picks.length && error && <p role="alert" className="mt-4 text-[14px]" style={{ color: "#B91C1C" }}>{error}</p>}

          {picks.length > 0 && (
            <form onSubmit={submit} className="mt-8 border-t max-w-[520px]" style={{ borderColor: "var(--paper-line)" }}>
              {picks.map((p, i) => {
                const others = picks.filter((o) => o !== p);
                return (
                  <PickRow
                    key={`${p.date}-${p.s}`}
                    pick={p}
                    zone={zone}
                    myZone={myZone}
                    days={DAY_NAMES.map((_, n) => addDays(mondayOf(p.date), n)).filter((d) => d === p.date || firstFree(d, others) !== null)}
                    starts={steps.filter((m) => free(p.date, m) && !inPicks(p.date, m, others))}
                    ends={steps.filter((m) => m >= p.s && extend(p.date, p.s, m + STEP - p.s, others) === m + STEP).map((m) => m + STEP)}
                    skipped={p.weekly ? skippedWeeks(p, { last: page.last_day, zone, daysOff, busy }) : []}
                    onDay={(d) => { const s = firstFree(d, others); change([...others, { ...p, date: d, s, e: extend(d, s, p.e - p.s, others) }]); }}
                    onStart={(s) => change([...others, { ...p, s, e: extend(p.date, s, p.e - p.s, others) }])}
                    onEnd={(e) => change([...others, { ...p, e }])}
                    onWeekly={(weekly) => change([...others, { ...p, weekly }])}
                    onRemove={picks.length > 1 ? () => change(others) : null}
                  />
                );
              })}
              {picks.length < MAX_PICKS && openDays.length > 0 && (
                <div className="mt-4"><Button variant="outline" icon="plus" onClick={addFromList} disabled={sending}>Add another lesson</Button></div>
              )}
              {clash && (
                <p role="alert" className="mt-4 text-[14px]" style={{ color: "#B91C1C" }}>
                  {capital(pickText(clash.pick, zone))} is already covered by your weekly lesson from {formatDay(clash.weekly.date)}. Remove one of them.
                </p>
              )}

              <div className="mt-4">
                <Labelled label="Student's name">
                  <input className={field} style={fieldStyle} value={name} maxLength={60} autoComplete="name" onChange={(e) => setName(e.target.value)} />
                </Labelled>
              </div>
              {error && <p role="alert" className="mt-3 text-[14px]" style={{ color: "#B91C1C" }}>{error}</p>}
              <div className="mt-5 flex items-center gap-3">
                <Button type="submit" size="lg" disabled={sending || !!clash}>{sending ? "Sending…" : picks.length > 1 ? `Request ${picks.length} lessons` : "Request this time"}</Button>
                <Button variant="ghost" onClick={() => change([])} disabled={sending}>{picks.length > 1 ? "Clear all" : "Clear"}</Button>
              </div>
              <p className="mt-4 text-[12.5px] text-slate-500">
                MatchTutor stores this name and {picks.length > 1 ? "these lessons" : "lesson"} for your tutor. See our{" "}
                <Link href="/privacy-policy" target="_blank" className="accent-link accent-link--glow">Privacy Policy</Link>.
              </p>
            </form>
          )}
        </>
      )}
    </main>
  );
}

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const pickText = (p, zone) => {
  const from = toInstant(p.date, p.s, zone);
  return `${p.weekly ? "weekly from " : ""}${formatLesson(from, new Date(from.getTime() + (p.e - p.s) * 60000), zone)}`;
};

// Weeks a weekly booking would miss, worked out the way the database does.
function skippedWeeks(p, { last, zone, daysOff, busy }) {
  const out = [];
  for (let d = addDays(p.date, 7); d <= last; d = addDays(d, 7)) {
    const s = toInstant(d, p.s, zone).getTime();
    const e = s + (p.e - p.s) * 60000;
    if (daysOff.has(d) || busy.some(([bs, be]) => bs < e && be > s)) out.push(d);
  }
  return out;
}

// One chosen lesson, with the same choice as plain menus for phones and screen readers.
function PickRow({ pick, zone, myZone, days, starts, ends, skipped, onDay, onStart, onEnd, onWeekly, onRemove }) {
  const from = toInstant(pick.date, pick.s, zone);
  const to = new Date(from.getTime() + (pick.e - pick.s) * 60000);
  const title = formatLesson(from, to, zone);
  return (
    <div role="group" aria-label={title} className="py-6 border-b" style={{ borderColor: "var(--paper-line)" }}>
      <div className="flex items-start justify-between gap-4">
        <h2 className="text-[20px]" style={{ color: "var(--ink-graphite)", fontWeight: 300 }}>{title}</h2>
        {onRemove && (
          <button type="button" onClick={onRemove} aria-label={`Remove ${title}`} className="h-8 shrink-0 text-[14px]" style={{ color: "#B91C1C" }}>Remove</button>
        )}
      </div>
      <p className="text-[13.5px] text-slate-600 mt-1">
        {formatDuration(pick.e - pick.s)}, {zoneCity(zone)} time
        {myZone && zonesDiffer(from, zone, myZone) && <><br />Your time: {formatLesson(from, to, myZone)}</>}
      </p>
      <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-2">
        <div className="col-span-2 sm:col-span-1 min-w-0">
          <Labelled label="Day">
            <SelectBox className={field} style={fieldStyle} value={pick.date} onChange={(e) => onDay(e.target.value)}>
              {days.map((d) => <option key={d} value={d}>{formatDay(d)}</option>)}
            </SelectBox>
          </Labelled>
        </div>
        <Labelled label="Start">
          <SelectBox className={field} style={fieldStyle} value={pick.s} onChange={(e) => onStart(Number(e.target.value))}>
            {starts.map((m) => <option key={m} value={m}>{formatMinutes(m)}</option>)}
          </SelectBox>
        </Labelled>
        <Labelled label="End">
          <SelectBox className={field} style={fieldStyle} value={pick.e} onChange={(e) => onEnd(Number(e.target.value))}>
            {ends.map((m) => <option key={m} value={m}>{formatMinutes(m)}</option>)}
          </SelectBox>
        </Labelled>
      </div>
      <label className="mt-4 flex items-start gap-2.5 cursor-pointer text-[14.5px] text-slate-800">
        <input type="checkbox" checked={pick.weekly} onChange={(e) => onWeekly(e.target.checked)} className="mt-1" style={{ accentColor: "var(--accent)" }} />
        <span>
          Same time every week
          <span className="block text-[13px] text-slate-600">
            Repeats until you or your tutor end it.
            {skipped.length > 0 && ` Not available on ${listDates(skipped)}, so those weeks are skipped.`}
          </span>
        </span>
      </label>
    </div>
  );
}

// After sending several: every lesson has its own private page.
function Sent({ lessons, tutorName }) {
  return (
    <main className="max-w-[620px] mx-auto px-4 sm:px-6 py-10 sm:py-14 min-h-[70vh]">
      <h1 className="text-[30px] leading-tight" style={{ color: "var(--ink-graphite)", fontWeight: 300, letterSpacing: "-0.02em" }}>
        {lessons.length} requests sent
      </h1>
      <p className="mt-2 text-[15px] text-slate-600">
        {tutorName ?? "Your tutor"} will accept or decline each one. We can&apos;t email you, so open a lesson&apos;s page to see the answer.
      </p>
      <ul className="mt-6 border-t" style={{ borderColor: "var(--paper-line)" }}>
        {lessons.map((l) => (
          <li key={l.token} className="py-4 border-b flex items-center justify-between gap-4" style={{ borderColor: "var(--paper-line)" }}>
            <span className="text-[15px]" style={{ color: "var(--ink-graphite)" }}>{capital(l.text)}</span>
            <Link href={`/lesson/${l.token}`} className="accent-link shrink-0 text-[14px]">Lesson page</Link>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[13px] text-slate-500">
        Each page has its own private link, where you can also cancel. This browser will remember them.
      </p>
      <div className="mt-6"><Button variant="outline" onClick={() => window.location.reload()}>Book more times</Button></div>
    </main>
  );
}

function listDates(dates) {
  const shown = dates.slice(0, 4).map((d) => formatDate(d)).join(", ");
  return dates.length > 4 ? `${shown} and ${dates.length - 4} more` : shown;
}

function Labelled({ label, children }) {
  return (
    <label className="block min-w-0">
      <span className="block text-[13px] font-medium text-slate-700 mb-1">{label}</span>
      {children}
    </label>
  );
}

function NavArrow({ dir, onClick, disabled }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={dir === "left" ? "Previous week" : "Next week"}
      className="inline-flex items-center justify-center w-10 h-10 rounded-md disabled:opacity-30"
      style={{ color: "var(--ink-graphite)" }}
    >
      <Icon name={`chevron-${dir}`} size={18} />
    </button>
  );
}
