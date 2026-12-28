"use client";
import { useState } from "react";
import { SelectBox } from "@/components/SelectBox";
import { Button } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { GridKey, WeekGrid } from "@/components/WeekGrid";
import { googleCalendarUrl } from "@/lib/bookingCalendar";
import {
  STEP, DAY_NAMES, addDays, formatDate, formatDuration, formatLesson, formatMinutes, isOpen, mondayOf,
  parseMoney, suggestedCents, toClock, toLocal, weekday, zoneCity,
} from "@/lib/bookingTime";
import { ExportModal } from "./ExportModal";
import { ErrorText, Heading, Labelled, Modal, TextButton, inputClass, inputStyle, rule } from "./parts";

const NEW = "new";
const endOf = (startsAt, min) => new Date(Date.parse(startsAt) + min * 60000).toISOString();
const listDates = (dates) =>
  dates.slice(0, 5).map((d) => formatDate(d)).join(", ") + (dates.length > 5 ? ` and ${dates.length - 5} more` : "");

export function CalendarTab(props) {
  const { data, zone, today, week, goToWeek, act, busy, tell, lessonUrl, ask, now } = props;
  const [accepting, setAccepting] = useState(null);
  const [adding, setAdding] = useState(null); // { date, s, e }
  const [open, setOpen] = useState(null); // lesson
  const [picked, setPicked] = useState([]);
  const [exporting, setExporting] = useState(false);

  const hours = data.settings.weekly_hours;
  const daysOff = new Set(data.days_off);
  const dates = DAY_NAMES.map((_, i) => addDays(week, i));
  const placed = data.lessons.map((l) => {
    const s = toLocal(l.starts_at, zone);
    const col = dates.indexOf(s.date);
    return { l, col, s: s.minutes, e: Math.min(1440, s.minutes + (Date.parse(l.ends_at) - Date.parse(l.starts_at)) / 60000) };
  }).filter((b) => b.col >= 0);

  // Show the tutor's hours plus anything booked outside them, never a sliver.
  const bounds = [...hours, ...placed];
  const startMin = Math.min(960, ...bounds.map((b) => Math.floor(b.s / 60) * 60));
  const endMin = Math.max(1200, ...bounds.map((b) => Math.ceil(b.e / 60) * 60));

  const decline = async (ids) => {
    const reqs = data.requests.filter((r) => ids.includes(r.id));
    const n = await act("decline_bookings", { p_booking_ids: ids });
    setPicked([]);
    if (n === 1 && reqs.length === 1) {
      const r = reqs[0];
      tell("Request declined", `Hi ${r.name}, sorry, I can't do ${formatLesson(r.starts_at, null, zone)}. Please use my booking link to pick another time.`);
    }
  };

  return (
    <>
      {data.requests.length > 0 && (
        <section className="mb-10">
          <div className="flex items-center justify-between gap-3">
            <Heading>Waiting for your answer</Heading>
            {picked.length > 0 && (
              <Button variant="outline" size="sm" disabled={busy} onClick={() => decline(picked)}>Decline {picked.length} selected</Button>
            )}
          </div>
          <ul className="mt-3 border-t" style={rule}>
            {data.requests.map((r) => (
              <li key={r.id} className="py-4 border-b flex flex-wrap items-center gap-x-4 gap-y-3" style={rule}>
                {data.requests.length > 1 && (
                  <input
                    type="checkbox"
                    aria-label={`Select the request from ${r.name}`}
                    checked={picked.includes(r.id)}
                    onChange={(e) => setPicked(e.target.checked ? [...picked, r.id] : picked.filter((x) => x !== r.id))}
                    style={{ accentColor: "var(--accent)", width: 17, height: 17 }}
                  />
                )}
                <div className="flex-1 min-w-[220px]">
                  <div className="text-[15.5px] font-medium break-words" style={{ color: "var(--ink-graphite)" }}>{r.name}</div>
                  <div className="text-[14px] text-slate-600">
                    {r.weekly && "Weekly from "}{formatLesson(r.starts_at, endOf(r.starts_at, r.duration_min), zone)}
                  </div>
                  {r.skipped.length > 0 && <div className="text-[13px] text-slate-500">Skips {listDates(r.skipped)}</div>}
                </div>
                <div className="flex gap-2">
                  <Button disabled={busy} onClick={() => setAccepting(r)}>Accept</Button>
                  <Button variant="outline" disabled={busy} onClick={() => decline([r.id])}>Decline</Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-1">
          <Arrow dir="left" onClick={() => goToWeek(addDays(week, -7))} />
          <Arrow dir="right" onClick={() => goToWeek(addDays(week, 7))} />
          <span className="ml-1 text-[15px] font-medium" style={{ color: "var(--ink-graphite)" }}>
            {formatDate(week)} to {formatDate(addDays(week, 6), { year: true })}
          </span>
          {week !== mondayOf(today) && <span className="ml-3"><TextButton onClick={() => goToWeek(mondayOf(today))}>This week</TextButton></span>}
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="outline" icon="calendar" onClick={() => setExporting(true)}>Export calendar</Button>
          <Button variant="outline" icon="plus" onClick={() => setAdding({ date: dates.includes(today) ? today : dates[0], s: 960, e: 1020 })}>Add a lesson</Button>
        </div>
      </div>
      <WeekGrid
        columns={dates.map((d, i) => ({ key: d, label: DAY_NAMES[i], sub: daysOff.has(d) ? "Day off" : formatDate(d) }))}
        startMin={startMin}
        endMin={endMin}
        cell={(col, min) => (isOpen(hours, weekday(dates[col]), min) && !daysOff.has(dates[col]) ? "open" : "closed")}
        blocks={placed.map(({ l, col, s, e }) => ({
          key: l.id, col, s, e,
          tone: l.status === "held" ? "held" : "booked",
          label: l.status === "held" ? `${l.name} (request)` : props.nameOf(l.student_id),
          onClick: () => (l.status === "held" ? setAccepting(data.requests.find((r) => r.id === l.booking_id) ?? null) : setOpen(l)),
        }))}
      />
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-slate-500">
        <GridKey fill="var(--accent-soft)" icon="check">Open to students</GridKey>
        <GridKey fill="var(--accent)">Booked</GridKey>
        <GridKey fill="var(--paper)" dashed>Waiting for your answer</GridKey>
        <span>{zoneCity(zone)} time</span>
      </div>

      {accepting && (
        <AcceptModal
          {...props}
          request={accepting}
          onClose={() => setAccepting(null)}
          onDone={(result) => {
            const r = accepting;
            setAccepting(null);
            if (!result.applied) {
              tell("This request has closed", `Hi ${r.name}, the time you asked for is no longer available. Please use my booking link to pick another.`);
              return;
            }
            tell("Lesson accepted", `Hi ${r.name}, your ${r.weekly ? "weekly lessons are" : "lesson is"} confirmed${r.weekly ? ", starting" : " for"} ${formatLesson(r.starts_at, endOf(r.starts_at, r.duration_min), zone)}.\n\nDetails and calendar: ${lessonUrl(r.token)}`);
          }}
        />
      )}
      {exporting && <ExportModal {...props} onClose={() => setExporting(false)} />}
      {adding && <AddModal {...props} start={adding} onClose={() => setAdding(null)} />}
      {open && (
        <LessonModal
          {...props}
          lesson={open}
          onClose={() => setOpen(null)}
          onCancel={() => {
            const l = open;
            const past = Date.parse(l.starts_at) <= Date.parse(now);
            const who = props.nameOf(l.student_id);
            setOpen(null);
            ask({
              title: past ? "Mark as not held?" : "Cancel this lesson?",
              body: past ? "It will be removed from your calendar and won't count as owed." : `${who}, ${formatLesson(l.starts_at, l.ends_at, zone)}.`,
              label: past ? "Mark as not held" : "Cancel lesson",
              run: async () => {
                const ok = await act("cancel_booking_lesson", { p_lesson_id: l.id });
                if (ok && !past) tell("Lesson cancelled", `Hi ${who}, I need to cancel our lesson on ${formatLesson(l.starts_at, l.ends_at, zone)}. If you added it to your calendar, please remove it.`);
              },
            });
          }}
        />
      )}
    </>
  );
}

function Arrow({ dir, onClick }) {
  return (
    <button type="button" onClick={onClick} aria-label={dir === "left" ? "Previous week" : "Next week"} className="w-10 h-10 inline-flex items-center justify-center rounded-md" style={{ color: "var(--ink-graphite)" }}>
      <Icon name={`chevron-${dir}`} size={18} />
    </button>
  );
}

// An existing student or a new one. Two students can share a name, so the
// tutor always makes this choice; an exact match is only preselected.
function StudentChoice({ students, value, onChange, name, onName }) {
  return (
    <div className="grid gap-3">
      {students.length > 0 && (
        <Labelled label="Student">
          <SelectBox className={inputClass} style={inputStyle} value={value} onChange={(e) => onChange(e.target.value)}>
            <option value={NEW}>New student</option>
            {students.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </SelectBox>
        </Labelled>
      )}
      {value === NEW && (
        <Labelled label={students.length ? "New student's name" : "Student's name"}>
          <input className={inputClass} style={inputStyle} maxLength={60} value={name} onChange={(e) => onName(e.target.value)} />
        </Labelled>
      )}
    </div>
  );
}

function AmountField({ value, onChange, rate }) {
  return (
    <Labelled label="Price per lesson" hint={rate ? "Based on your hourly rate. Change it if you like." : "Leave blank if you don't want to track an amount."}>
      <input className={inputClass} style={inputStyle} inputMode="decimal" placeholder="$" value={value} onChange={(e) => onChange(e.target.value)} />
    </Labelled>
  );
}

const moneyText = (cents) => (cents == null ? "" : String(cents / 100));

function AcceptModal({ data, zone, request: r, act, busy, onClose, onDone }) {
  const match = data.students.find((s) => s.name.toLowerCase() === r.name.toLowerCase());
  const [student, setStudent] = useState(match?.id ?? NEW);
  const [name, setName] = useState(r.name);
  const [amount, setAmount] = useState(moneyText(suggestedCents(data.rate, r.duration_min)));
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    const cents = parseMoney(amount);
    if (cents === undefined) return setError("Enter the price as a number, such as 70 or 70.50.");
    if (student === NEW && !name.trim()) return setError("Enter the student's name.");
    const result = await act("accept_booking", {
      p_booking_id: r.id, p_student_id: student === NEW ? null : student, p_new_name: student === NEW ? name : null, p_amount_cents: cents,
    });
    if (result) onDone(result);
    else setError("That didn't work. Please try again.");
  };

  return (
    <Modal title="Accept this lesson" onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4">
        <p className="text-[14.5px] text-slate-700">
          <span className="font-medium">{r.name}</span><br />
          {r.weekly && "Weekly from "}{formatLesson(r.starts_at, endOf(r.starts_at, r.duration_min), zone)} ({formatDuration(r.duration_min)})
          {r.skipped.length > 0 && <span className="block text-[13px] text-slate-500 mt-1">Skips {listDates(r.skipped)}</span>}
        </p>
        <StudentChoice students={data.students} value={student} onChange={setStudent} name={name} onName={setName} />
        <AmountField value={amount} onChange={setAmount} rate={data.rate} />
        <ErrorText>{error}</ErrorText>
        <div className="flex gap-2.5">
          <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Accept"}</Button>
          <Button variant="ghost" onClick={onClose}>Close</Button>
        </div>
      </form>
    </Modal>
  );
}

function AddModal({ data, start, act, busy, tell, zone, onClose }) {
  const [student, setStudent] = useState(data.students[0]?.id ?? NEW);
  const [name, setName] = useState("");
  const [date, setDate] = useState(start.date);
  const [s, setS] = useState(start.s);
  const [dur, setDur] = useState(start.e - start.s);
  const [weekly, setWeekly] = useState(false);
  const [amount, setAmount] = useState(moneyText(suggestedCents(data.rate, start.e - start.s)));
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState(null);

  const times = Array.from({ length: 1440 / STEP }, (_, i) => i * STEP);
  const submit = async (e) => {
    e.preventDefault();
    const cents = parseMoney(amount);
    if (!date) return setError("Choose a date.");
    if (cents === undefined) return setError("Enter the price as a number, such as 70 or 70.50.");
    if (student === NEW && !name.trim()) return setError("Enter the student's name.");
    const result = await act("add_tutor_lesson", {
      p_student_id: student === NEW ? null : student, p_name: student === NEW ? name : null,
      p_date: date, p_time: toClock(s), p_duration_min: dur, p_weekly: weekly, p_amount_cents: cents,
    });
    if (!result) return setError("That time couldn't be added. It may overlap another lesson, or be a day off.");
    onClose();
    if (result.skipped?.length) tell("Lesson added", `Some weeks were skipped because of a day off or another lesson: ${listDates(result.skipped)}.`, false);
  };

  return (
    <Modal title="Add a lesson" onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4">
        <StudentChoice students={data.students} value={student} onChange={setStudent} name={name} onName={setName} />
        <Labelled label="Date" hint={`Times are ${zoneCity(zone)} time.`}>
          <input type="date" className={inputClass} style={inputStyle} value={date} onChange={(e) => setDate(e.target.value)} />
        </Labelled>
        <div className="grid grid-cols-2 gap-3">
          <Labelled label="Start">
            <SelectBox className={inputClass} style={inputStyle} value={s} onChange={(e) => setS(Number(e.target.value))}>
              {times.map((m) => <option key={m} value={m}>{formatMinutes(m)}</option>)}
            </SelectBox>
          </Labelled>
          <Labelled label="Length">
            <SelectBox className={inputClass} style={inputStyle} value={dur} onChange={(e) => {
              const d = Number(e.target.value);
              setDur(d);
              if (!touched) setAmount(moneyText(suggestedCents(data.rate, d)));
            }}>
              {Array.from({ length: 16 }, (_, i) => (i + 1) * STEP).map((m) => <option key={m} value={m}>{formatDuration(m)}</option>)}
            </SelectBox>
          </Labelled>
        </div>
        <label className="flex items-center gap-2.5 text-[14.5px] text-slate-800 cursor-pointer">
          <input type="checkbox" checked={weekly} onChange={(e) => setWeekly(e.target.checked)} style={{ accentColor: "var(--accent)" }} />
          Repeat every week
        </label>
        <AmountField value={amount} onChange={(v) => { setTouched(true); setAmount(v); }} rate={data.rate} />
        <ErrorText>{error}</ErrorText>
        <div className="flex gap-2.5">
          <Button type="submit" disabled={busy}>{busy ? "Adding…" : "Add lesson"}</Button>
          <Button variant="ghost" onClick={onClose}>Close</Button>
        </div>
      </form>
    </Modal>
  );
}

function LessonModal({ lesson: l, data, zone, nameOf, act, busy, now, onClose, onCancel }) {
  const who = nameOf(l.student_id);
  const [amount, setAmount] = useState(moneyText(l.amount_cents));
  const [future, setFuture] = useState(false);
  const [paid, setPaid] = useState(!!l.paid_at);
  const [student, setStudent] = useState(l.student_id);
  const [error, setError] = useState(null);
  const past = Date.parse(l.starts_at) <= Date.parse(now);

  const save = async () => {
    const cents = parseMoney(amount);
    if (cents === undefined) return setError("Enter the price as a number, such as 70 or 70.50.");
    const steps = [];
    if (cents !== l.amount_cents || future) steps.push(["set_lesson_amount", { p_lesson_id: l.id, p_amount_cents: cents, p_and_future: future }]);
    if (paid !== !!l.paid_at) steps.push(["set_lesson_paid", { p_lesson_id: l.id, p_paid: paid }]);
    if (student !== l.student_id) steps.push(["move_booking_to_student", { p_booking_id: l.booking_id, p_student_id: student }]);
    for (const [fn, args] of steps) {
      if ((await act(fn, args)) === undefined) return setError("That didn't save. Please try again.");
    }
    onClose();
  };

  return (
    <Modal title={who} onClose={onClose}>
      <p className="text-[14.5px] text-slate-700">
        {formatLesson(l.starts_at, l.ends_at, zone)}
        {l.weekly && <span className="block text-[13px] text-slate-500">Repeats weekly. End it from the Students tab.</span>}
      </p>
      <div className="mt-2 flex gap-5 text-[14px]">
        <a className="accent-link h-9 inline-flex items-center" target="_blank" rel="noopener noreferrer" href={googleCalendarUrl({ title: `Lesson with ${who}`, startsAt: l.starts_at, endsAt: l.ends_at })}>Google Calendar</a>
        {!past && <a className="accent-link h-9 inline-flex items-center" href={`/lesson/${l.token}/calendar.ics?lesson=${l.id}&for=tutor`}>iCal</a>}
      </div>
      <div className="mt-3 grid gap-4">
        <Labelled label="Price">
          <input className={inputClass} style={inputStyle} inputMode="decimal" placeholder="$" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Labelled>
        {l.weekly && (
          <label className="flex items-center gap-2.5 text-[14.5px] text-slate-800 cursor-pointer">
            <input type="checkbox" checked={future} onChange={(e) => setFuture(e.target.checked)} style={{ accentColor: "var(--accent)" }} />
            Use this price for later unpaid lessons too
          </label>
        )}
        <label className="flex items-center gap-2.5 text-[14.5px] text-slate-800 cursor-pointer">
          <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} style={{ accentColor: "var(--accent)" }} />
          Paid
        </label>
        {data.students.length > 1 && (
          <Labelled label="Student" hint={l.weekly && student !== l.student_id ? "Moves every lesson in this weekly booking." : null}>
            <SelectBox className={inputClass} style={inputStyle} value={student} onChange={(e) => setStudent(e.target.value)}>
              {data.students.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </SelectBox>
          </Labelled>
        )}
        <ErrorText>{error}</ErrorText>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</Button>
          <Button variant="ghost" onClick={onClose}>Close</Button>
          <span className="ml-auto"><TextButton danger onClick={onCancel}>{past ? "Didn't happen" : "Cancel lesson"}</TextButton></span>
        </div>
      </div>
    </Modal>
  );
}

