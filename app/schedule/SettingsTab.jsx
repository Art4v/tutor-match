"use client";
import { useState } from "react";
import { SelectBox } from "@/components/SelectBox";
import { Button } from "@/components/ui";
import { WeekGrid } from "@/components/WeekGrid";
import { BOOKING_ZONES, DAY_NAMES, addDays, formatDay, isOpen, paintHours } from "@/lib/bookingTime";
import { ErrorText, Heading, Labelled, TextButton, inputClass, inputStyle, rule } from "./parts";

const NOTICE = [
  [0, "Any time before it starts"], [12, "12 hours before"], [24, "24 hours before"], [48, "2 days before"], [72, "3 days before"], [168, "1 week before"],
];

// Also the first-time setup screen (`setup`), pre-filled from the tutor's
// profile availability. Saved hours are separate from the profile from then on.
export function SettingsTab({ data, today, act, busy, ask, defaults, setup = false }) {
  const s = data.settings;
  const [hours, setHours] = useState(s?.weekly_hours ?? defaults.hours);
  const [zone, setZone] = useState(s?.timezone ?? defaults.timezone);
  const [notice, setNotice] = useState(s?.cancel_notice_hours ?? 24);
  const [accepting, setAccepting] = useState(s?.accepting ?? true);
  const [allHours, setAllHours] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(null);

  const early = Math.min(480, ...hours.map((h) => h.s));
  const late = Math.max(1260, ...hours.map((h) => h.e));
  const change = (fn) => (v) => { fn(v); setSaved(false); };

  const save = async () => {
    if (setup && !hours.length) return setError("Mark at least one time you're free.");
    setError(null);
    const ok = await act("save_booking_settings", {
      p_timezone: zone, p_weekly_hours: hours, p_cancel_notice_hours: notice, p_accepting: accepting,
    });
    if (ok !== undefined) setSaved(true);
  };

  const gridLinks = (
    <div className="flex gap-5">
      <TextButton onClick={() => setAllHours(!allHours)}>{allHours ? "Show daytime only" : "Show all 24 hours"}</TextButton>
      {hours.length > 0 && <TextButton onClick={() => { setHours([]); setSaved(false); }}>Clear all</TextButton>}
    </div>
  );

  return (
    <div className={setup ? "mt-8 lg:mt-7 lg:flex-1 lg:min-h-0" : ""}>
      <div className={`grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_260px] ${setup ? "lg:h-full" : ""}`}>
        <div className="min-w-0 min-h-0 lg:flex lg:flex-col">
          {!setup && (
            <div className="flex flex-wrap items-center justify-between gap-x-5">
              <Heading>Your usual week</Heading>
              {gridLinks}
            </div>
          )}
          {!setup && (
            <p className="mb-4 lg:mb-3 text-[14px] text-slate-600">
              Drag over the times you&apos;re free. Drag over ticked times to remove them.
              <span className="lg:hidden"> On a phone, tap the first time, then the last.</span>
            </p>
          )}
          <div className={setup ? "lg:flex-1 lg:min-h-0 lg:overflow-y-auto" : ""}>
            <WeekGrid
              span
              fill={setup}
              columns={DAY_NAMES.map((d) => ({ key: d, label: d }))}
              startMin={allHours ? 0 : Math.floor(early / 60) * 60}
              endMin={allHours ? 1440 : Math.ceil(late / 60) * 60}
              cell={(col, min) => (isOpen(hours, col, min) ? "open" : "closed")}
              onSelect={({ c1, c2, s: from, e, from: state }) => {
                setHours(paintHours(hours, { d1: c1, d2: c2, s: from, e, on: state !== "open" }));
                setSaved(false);
              }}
            />
          </div>
        </div>

        <div className={`grid content-start sm:grid-cols-2 lg:grid-cols-1 gap-5 ${setup ? "" : "lg:pt-[72px]"}`}>
          {setup && <div className="-mt-2 -mb-2 sm:col-span-2 lg:col-span-1">{gridLinks}</div>}
          <Labelled label="Time zone" hint={!setup && s && zone !== s.timezone ? "Lessons already booked keep their original time." : null}>
            <SelectBox className={inputClass} style={inputStyle} value={zone} onChange={(e) => change(setZone)(e.target.value)}>
              {BOOKING_ZONES.map((z) => <option key={z.id} value={z.id}>{z.label}</option>)}
            </SelectBox>
          </Labelled>
          <Labelled label="Students can cancel up to">
            <SelectBox className={inputClass} style={inputStyle} value={notice} onChange={(e) => change(setNotice)(Number(e.target.value))}>
              {NOTICE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </SelectBox>
          </Labelled>
          <div className="sm:col-span-2 lg:col-span-1">
            {!setup && (
              <div className="mb-5">
                <Check checked={accepting} onChange={change(setAccepting)}>Accept new requests through my link</Check>
              </div>
            )}
            <div className="flex items-center gap-3">
              <Button size={setup ? "lg" : "md"} disabled={busy} onClick={save}>{busy ? "Saving…" : setup ? "Create my booking link" : "Save changes"}</Button>
              {saved && !busy && <span role="status" className="text-[14px]" style={{ color: "var(--accent)" }}>Saved</span>}
            </div>
            <ErrorText>{error}</ErrorText>
          </div>
        </div>
      </div>

      {!setup && (
        <>
          <DaysOff data={data} today={today} act={act} busy={busy} />
          <section className="mt-10 pt-7 border-t" style={rule}>
            <Heading>Reset your booking link</Heading>
            <p className="mt-1 mb-4 text-[14px] text-slate-600 max-w-[600px]">
              If your link has spread to people you don&apos;t teach, make a new one. The old link stops working straight away. Lessons already booked are not affected.
            </p>
            <Button variant="outline" disabled={busy} onClick={() => ask({
              title: "Reset your booking link?",
              body: "You'll need to send the new link to every student.",
              label: "Reset link",
              run: () => act("reset_booking_link"),
            })}>Reset link</Button>
          </section>
        </>
      )}
    </div>
  );
}

function Check({ checked, onChange, children }) {
  return (
    <label className="flex items-start gap-2.5 text-[14.5px] text-slate-800 cursor-pointer">
      <input type="checkbox" className="mt-1" checked={checked} onChange={(e) => onChange(e.target.checked)} style={{ accentColor: "var(--accent)" }} />
      <span>{children}</span>
    </label>
  );
}

function DaysOff({ data, today, act, busy }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [note, setNote] = useState(null);

  // Consecutive days read as one entry.
  const runs = [];
  for (const d of data.days_off.filter((x) => x >= today)) {
    const last = runs[runs.length - 1];
    if (last && addDays(last.to, 1) === d) last.to = d;
    else runs.push({ from: d, to: d });
  }

  const add = async (e) => {
    e.preventDefault();
    setNote(null);
    const n = await act("set_booking_days_off", { p_from: from, p_to: to || from, p_off: true });
    if (n === undefined) return;
    setFrom("");
    setTo("");
    if (n > 0) setNote(`You still have ${n} ${n === 1 ? "lesson" : "lessons"} booked then. Cancel ${n === 1 ? "it" : "them"} from the calendar if you need to.`);
  };

  return (
    <section className="mt-10 pt-7 border-t" style={rule}>
      <Heading>Days off</Heading>
      <p className="mt-1 mb-4 text-[14px] text-slate-600">Students can&apos;t book these dates, and new weekly lessons skip them.</p>
      <form onSubmit={add} className="flex flex-wrap items-end gap-3">
        <Labelled label="From"><input type="date" required min={today} className={inputClass} style={inputStyle} value={from} onChange={(e) => setFrom(e.target.value)} /></Labelled>
        <Labelled label="To (optional)"><input type="date" min={from || today} className={inputClass} style={inputStyle} value={to} onChange={(e) => setTo(e.target.value)} /></Labelled>
        <Button type="submit" variant="outline" disabled={busy || !from}>Add</Button>
      </form>
      {note && <p role="status" className="mt-3 text-[14px] text-slate-700">{note}</p>}
      {runs.length > 0 && (
        <ul className="mt-4 border-t max-w-[520px]" style={rule}>
          {runs.map((r) => (
            <li key={r.from} className="py-2 border-b flex items-center justify-between text-[14.5px] text-slate-800" style={rule}>
              {formatDay(r.from)}{r.to !== r.from && ` to ${formatDay(r.to)}`}
              <TextButton onClick={() => act("set_booking_days_off", { p_from: r.from, p_to: r.to, p_off: false })}>Remove</TextButton>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
