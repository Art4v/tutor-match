"use client";
import { useState } from "react";
import { SelectBox } from "@/components/SelectBox";
import { Button } from "@/components/ui";
import { addDays, formatDate, formatDay, formatDuration, formatLesson, formatMoney, toLocal } from "@/lib/bookingTime";
import { CopyButton, ErrorText, Heading, Labelled, Modal, TextButton, inputClass, inputStyle, rule } from "./parts";

const total = (lessons) => lessons.reduce((sum, l) => sum + (l.amount_cents ?? 0), 0);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function Empty({ children }) {
  return <p className="text-[15px] text-slate-600">{children}</p>;
}

/** "3 lessons, $210", leaving the money out when no price was set. */
function owedText(lessons) {
  const sum = total(lessons);
  return sum ? `${formatMoney(sum)} for ${plural(lessons.length, "lesson")}` : plural(lessons.length, "lesson");
}

export function PaymentsTab({ data, zone, act, busy, nameOf }) {
  const [showPaid, setShowPaid] = useState(false);
  const groups = data.students
    .map((s) => ({ ...s, lessons: data.owed.filter((l) => l.student_id === s.id) }))
    .filter((g) => g.lessons.length);

  const row = (l, withName) => (
    <li key={l.id} className="border-b" style={rule}>
      <label className="py-3 flex items-center gap-3 cursor-pointer">
        <input
          type="checkbox"
          checked={!!l.paid_at}
          disabled={busy}
          onChange={(e) => act("set_lesson_paid", { p_lesson_id: l.id, p_paid: e.target.checked })}
          style={{ accentColor: "var(--accent)", width: 18, height: 18 }}
        />
        <span className="flex-1 min-w-0 text-[14.5px] text-slate-700">
          {withName && <span className="font-medium">{nameOf(l.student_id)}, </span>}
          {formatLesson(l.starts_at, l.ends_at, zone)}
        </span>
        <span className="text-[14.5px] tabular-nums text-slate-800">{l.amount_cents == null ? "No price" : formatMoney(l.amount_cents)}</span>
      </label>
    </li>
  );

  return (
    <>
      <Heading>{data.owed.length ? `Owed to you: ${owedText(data.owed)}` : "Nothing owed"}</Heading>
      <p className="mt-1 mb-6 text-[14px] text-slate-600">
        {data.owed.length ? "Tick a lesson once it's been paid." : "Lessons appear here once they finish, until you tick them as paid."}
      </p>
      {groups.map((g) => (
        <section key={g.id} className="mb-8">
          <div className="flex justify-between gap-3 pb-2 border-b text-[15.5px] font-medium" style={{ ...rule, color: "var(--ink-graphite)" }}>
            <span className="break-words min-w-0">{g.name}</span>
            <span className="shrink-0">{owedText(g.lessons)}</span>
          </div>
          <ul>{g.lessons.map((l) => row(l, false))}</ul>
        </section>
      ))}
      {data.paid.length > 0 && (
        <>
          <TextButton onClick={() => setShowPaid(!showPaid)}>{showPaid ? "Hide paid lessons" : `Show paid lessons (${data.paid.length === 200 ? "latest 200" : data.paid.length})`}</TextButton>
          {showPaid && <ul className="border-t mt-2" style={rule}>{data.paid.map((l) => row(l, true))}</ul>}
        </>
      )}
    </>
  );
}

export function HomeworkTab({ data, today, zone, act, busy, nameOf, ask }) {
  const [student, setStudent] = useState(data.students[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [due, setDue] = useState(addDays(today, 7));
  const [error, setError] = useState(null);

  if (!data.students.length) return <Empty>Homework is a private checklist for you. It opens up once you have a student.</Empty>;

  const add = async (e) => {
    e.preventDefault();
    if (!note.trim()) return setError("Write what the homework is.");
    if (!due) return setError("Choose a due date.");
    setError(null);
    const ok = await act("add_booking_homework", { p_student_id: student, p_note: note, p_due_on: due });
    if (ok !== undefined) setNote("");
  };
  const open = data.homework.filter((h) => !h.done_at);
  const done = data.homework.filter((h) => h.done_at);

  const row = (h) => (
    <li key={h.id} className="py-3 border-b flex items-start gap-3" style={rule}>
      <input
        type="checkbox"
        aria-label={`${nameOf(h.student_id)}: ${h.note}`}
        checked={!!h.done_at}
        disabled={busy}
        onChange={(e) => act("set_homework_done", { p_homework_id: h.id, p_done: e.target.checked })}
        className="mt-1"
        style={{ accentColor: "var(--accent)", width: 18, height: 18 }}
      />
      <div className="flex-1 min-w-0">
        <div className="text-[15px] break-words text-slate-800"><span className="font-medium">{nameOf(h.student_id)}</span>: {h.note}</div>
        <div className="text-[13px]" style={{ color: !h.done_at && h.due_on < today ? "#B91C1C" : "var(--sage)" }}>
          {!h.done_at && h.due_on < today ? "Overdue, was due" : "Due"} {formatDay(h.due_on)}, set {formatDate(toLocal(h.created_at, zone).date)}
        </div>
      </div>
      <TextButton onClick={() => ask({ title: "Delete this homework?", body: h.note, label: "Delete", run: () => act("delete_booking_homework", { p_homework_id: h.id }) })}>Delete</TextButton>
    </li>
  );

  return (
    <>
      <form onSubmit={add} className="grid sm:grid-cols-[180px_minmax(0,1fr)_160px_auto] gap-3 sm:items-end">
        <Labelled label="Student">
          <SelectBox className={inputClass} style={inputStyle} value={student} onChange={(e) => setStudent(e.target.value)}>
            {data.students.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </SelectBox>
        </Labelled>
        <Labelled label="Homework">
          <input className={inputClass} style={inputStyle} maxLength={500} value={note} placeholder="Chapter 4, questions 1 to 10" onChange={(e) => setNote(e.target.value)} />
        </Labelled>
        <Labelled label="Due">
          <input type="date" className={inputClass} style={inputStyle} value={due} onChange={(e) => setDue(e.target.value)} />
        </Labelled>
        <Button type="submit" disabled={busy}>Add</Button>
      </form>
      <ErrorText>{error}</ErrorText>
      <p className="mt-2 text-[13px] text-slate-500">Only you can see this.</p>
      <ul className="mt-6 border-t" style={rule}>{open.map(row)}</ul>
      {!open.length && <p className="py-4 text-[14.5px] text-slate-600">No homework to check.</p>}
      {done.length > 0 && (
        <section className="mt-8">
          <Heading>Done in the last 30 days</Heading>
          <ul className="mt-2 border-t" style={rule}>{done.map(row)}</ul>
        </section>
      )}
    </>
  );
}

export function StudentsTab({ data, zone, act, busy, ask, tell, lessonUrl }) {
  const [editing, setEditing] = useState(null); // { id, name }
  if (!data.students.length) return <Empty>Students appear here once you accept their first lesson, or add one yourself from the calendar.</Empty>;

  return (
    <>
      <ul className="border-t" style={rule}>
        {data.students.map((s) => {
          const owed = data.owed.filter((l) => l.student_id === s.id);
          const homework = data.homework.filter((h) => h.student_id === s.id && !h.done_at).length;
          const weekly = data.weekly.filter((b) => b.student_id === s.id);
          return (
            <li key={s.id} className="py-4 border-b" style={rule}>
              <div className="flex flex-wrap items-center justify-between gap-x-6">
                <div className="min-w-0">
                  <div className="text-[16px] font-medium break-words" style={{ color: "var(--ink-graphite)" }}>{s.name}</div>
                  <div className="text-[13.5px] text-slate-600">
                    {[owed.length ? `Owes ${owedText(owed)}` : "Nothing owed", homework ? `${homework} homework to check` : null].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <div className="flex gap-5">
                  <TextButton onClick={() => setEditing({ id: s.id, name: s.name })}>Rename</TextButton>
                  <TextButton danger onClick={() => ask({
                    title: `Delete ${s.name}?`,
                    body: "This permanently deletes their lessons, payment history and homework, and cancels anything upcoming.",
                    label: "Delete student",
                    run: () => act("delete_booking_student", { p_student_id: s.id }),
                  })}>Delete</TextButton>
                </div>
              </div>
              {weekly.map((b) => (
                <div key={b.id} className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[14px] text-slate-700">
                  <span>
                    Weekly, {formatDuration(b.duration_min)}{b.next_starts_at ? `. Next: ${formatLesson(b.next_starts_at, null, zone)}` : ""}
                  </span>
                  <CopyButton size="sm" text={lessonUrl(b.token)} label="Copy their lesson link" />
                  <TextButton danger onClick={() => ask({
                    title: "End these weekly lessons?",
                    body: `Every upcoming lesson in ${s.name}'s weekly booking will be cancelled. Past lessons stay on record.`,
                    label: "End weekly lessons",
                    run: async () => {
                      const n = await act("end_booking", { p_booking_id: b.id });
                      if (n !== undefined) tell("Weekly lessons ended", `Hi ${s.name}, our weekly lessons have now ended. If you added them to your calendar, please remove any that are left.`);
                    },
                  })}>End</TextButton>
                </div>
              ))}
            </li>
          );
        })}
      </ul>
      {editing && (
        <Modal title="Rename student" onClose={() => setEditing(null)}>
          <form onSubmit={async (e) => {
            e.preventDefault();
            if ((await act("rename_booking_student", { p_student_id: editing.id, p_name: editing.name })) !== undefined) setEditing(null);
          }}>
            <Labelled label="Name">
              <input className={inputClass} style={inputStyle} maxLength={60} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </Labelled>
            <div className="mt-5"><Button type="submit" disabled={busy || !editing.name.trim()}>Save</Button></div>
          </form>
        </Modal>
      )}
    </>
  );
}
