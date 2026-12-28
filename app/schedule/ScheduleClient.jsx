"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getMySchedule } from "@/lib/supabase/bookings";
import { ConfirmModal } from "@/components/ConfirmModal";
import { Button } from "@/components/ui";
import { addDays, mondayOf, toInstant, toLocal } from "@/lib/bookingTime";
import { CopyButton, ErrorText, MessageModal } from "./parts";
import { CalendarTab } from "./CalendarTab";
import { HomeworkTab, PaymentsTab, StudentsTab } from "./PeopleTabs";
import { SettingsTab } from "./SettingsTab";

const TABS = [
  ["calendar", "Calendar"],
  ["payments", "Payments"],
  ["homework", "Homework"],
  ["students", "Students"],
  ["settings", "Settings"],
];

// Every change is one 0090 RPC followed by a refetch of the whole schedule, so
// no tab keeps its own copy of the data. Deliberately no router.refresh(): it
// remounts this component, losing the open week and any message on screen.
export function ScheduleClient({ initial, now, origin, defaults }) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const [data, setData] = useState(initial);
  const [tab, setTab] = useState("calendar");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [confirm, setConfirm] = useState(null); // { title, body, label, run }
  const [message, setMessage] = useState(null); // { title, text }

  const zone = data.settings?.timezone ?? defaults.timezone;
  const today = toLocal(now, zone).date;
  const [week, setWeek] = useState(mondayOf(today));
  const latest = useRef(0);

  const load = useCallback(async (monday, z) => {
    const id = ++latest.current;
    const next = await getMySchedule(
      supabase,
      toInstant(monday, 0, z).toISOString(),
      toInstant(addDays(monday, 7), 0, z).toISOString()
    );
    if (id === latest.current) setData(next); // a slower, older week never wins
  }, [supabase]);

  // Coming back to this page can show a copy the router kept, so check once.
  useEffect(() => {
    load(week, zone).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const goToWeek = async (monday) => {
    setWeek(monday);
    setError(null);
    try {
      await load(monday, zone);
    } catch {
      setError("Couldn't load that week. Please try again.");
    }
  };

  /** Run an RPC, refresh, and return its result, or undefined after showing the error. */
  const act = async (fn, args = {}) => {
    setBusy(true);
    setError(null);
    try {
      const { data: result, error: rpcError } = await supabase.rpc(fn, args);
      if (rpcError) {
        const readable = rpcError.hint || rpcError.code === "22023";
        if (!readable) console.error(`[schedule] ${fn}:`, rpcError);
        setError(readable ? rpcError.message : "Something went wrong. Please try again.");
        return undefined;
      }
      await load(week, args.p_timezone ?? zone);
      return result ?? null;
    } catch {
      setError("We couldn't reach MatchTutor. Check your connection and try again.");
      return undefined;
    } finally {
      setBusy(false);
    }
  };

  const nameOf = (id) => data.students.find((s) => s.id === id)?.name ?? "Student";
  const shared = {
    data, zone, today, now, origin, busy, act, nameOf,
    ask: setConfirm,
    tell: (title, text, forStudent = true) => setMessage({ title, text, forStudent }),
    lessonUrl: (token) => `${origin}/lesson/${token}`,
  };

  if (!data.settings) {
    return (
      <Page oneScreen>
        <h1 className="text-[34px] leading-tight" style={h1}>Let students book you with a link</h1>
        <p className="mt-3 lg:mt-2 text-[15px] text-slate-600 max-w-[600px] lg:max-w-none">
          Drag over the times you&apos;re usually free, and drag over ticked times to remove them.
          <span className="lg:hidden"> On a phone, tap the first time, then the last.</span> Then share one private link. Students
          pick a time and type their name, with no account needed. You accept each request and keep track of payments and homework here.
        </p>
        <ErrorText>{error}</ErrorText>
        <SettingsTab {...shared} defaults={defaults} setup />
      </Page>
    );
  }

  const link = `${origin}/book/${data.settings.link_token}`;
  const homeworkDue = data.homework.filter((h) => !h.done_at && h.due_on <= today).length;
  const counts = { calendar: data.requests.length, payments: data.owed.length, homework: homeworkDue };

  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <h1 className="text-[34px] leading-tight" style={h1}>Schedule</h1>
        <div className="flex items-center gap-2.5">
          <a href={link} target="_blank" rel="noopener noreferrer"><Button variant="outline">Preview</Button></a>
          <CopyButton text={link} label="Copy booking link" variant="primary" />
        </div>
      </div>
      {!data.settings.accepting && (
        <p className="mt-4 text-[14px] text-slate-600">New bookings are paused. Turn them back on in Settings.</p>
      )}

      <div role="tablist" aria-label="Schedule sections" className="mt-7 flex gap-6 border-b overflow-x-auto" style={{ borderColor: "var(--paper-line)" }}>
        {TABS.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            type="button"
            aria-selected={tab === key}
            onClick={() => { setTab(key); setError(null); }}
            className="h-11 text-[14.5px] font-medium whitespace-nowrap shrink-0"
            style={{ color: tab === key ? "var(--accent)" : "var(--ink-muted)", borderBottom: `2px solid ${tab === key ? "var(--accent)" : "transparent"}` }}
          >
            {label}{counts[key] ? ` (${counts[key]})` : ""}
          </button>
        ))}
      </div>
      <ErrorText>{error}</ErrorText>

      <div role="tabpanel" className="pt-7">
        {tab === "calendar" && <CalendarTab {...shared} week={week} goToWeek={goToWeek} />}
        {tab === "payments" && <PaymentsTab {...shared} />}
        {tab === "homework" && <HomeworkTab {...shared} />}
        {tab === "students" && <StudentsTab {...shared} />}
        {tab === "settings" && <SettingsTab {...shared} defaults={defaults} />}
      </div>

      {confirm && (
        <ConfirmModal
          title={confirm.title}
          body={confirm.body}
          confirmLabel={confirm.label}
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            await confirm.run();
            setConfirm(null);
          }}
        />
      )}
      {message && <MessageModal title={message.title} message={message.text} forStudent={message.forStudent} onClose={() => setMessage(null)} />}
    </Page>
  );
}

const h1 = { color: "var(--ink-graphite)", fontWeight: 300, letterSpacing: "-0.025em" };

// `oneScreen`: from lg, the height left between the 64px nav and the 125px
// SiteFooter, so all three fit in one screen.
function Page({ children, oneScreen }) {
  const height = oneScreen ? "py-10 lg:pt-4 lg:pb-8 lg:flex lg:flex-col lg:h-[calc(100dvh-189px)] lg:min-h-[420px]" : "py-10 sm:py-14 min-h-[70vh]";
  return <main className={`max-w-[1040px] mx-auto px-4 sm:px-6 ${height}`}>{children}</main>;
}
