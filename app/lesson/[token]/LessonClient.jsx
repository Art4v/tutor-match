"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { ConfirmModal } from "@/components/ConfirmModal";
import { forgetLesson } from "@/lib/rememberedLessons";
import { googleCalendarUrl } from "@/lib/bookingCalendar";
import { formatDate, formatLesson, zoneCity, zonesDiffer } from "@/lib/bookingTime";

const CLOSED = {
  declined: ["Your tutor can't do this time", "Use their booking link again to pick another time, or contact them directly."],
  withdrawn: ["You withdrew this request", "Use your tutor's booking link to ask for another time."],
  lapsed: ["This time has passed", "Your tutor didn't answer in time. Contact them, or use their booking link to pick another time."],
};

export function LessonClient({ token, lesson: initialLesson, now }) {
  const [lesson, setLesson] = useState(initialLesson);
  const [confirm, setConfirm] = useState(null); // { id, title, body, label }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);
  const [myZone, setMyZone] = useState(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => setMyZone(Intl.DateTimeFormat().resolvedOptions().timeZone || null), []);
  useEffect(() => {
    if (!lesson) forgetLesson(token);
  }, [lesson, token]);

  if (!lesson) {
    return (
      <Shell title="We can't find this lesson">
        <p className="text-[15px] text-slate-600">The link may be incomplete, or the lesson has been removed. Ask your tutor for help.</p>
      </Shell>
    );
  }

  const tutor = lesson.tutor_name ?? "your tutor";
  const zone = lesson.timezone;
  const live = lesson.lessons.filter((l) => l.status !== "cancelled");
  const cutoff = Date.parse(now) + lesson.cancel_notice_hours * 3600000;
  const canCancel = (l) => Date.parse(l.starts_at) > Date.parse(now) && Date.parse(l.starts_at) >= cutoff;
  const pending = lesson.status === "pending";
  const cancelled = lesson.lessons.filter((l) => l.status === "cancelled");

  const cancel = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/book/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, lessonId: confirm.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error || "Something went wrong. Please try again.");
      else if (data.lesson) setLesson(data.lesson);
    } catch {
      setError("We couldn't reach MatchTutor. Check your connection and try again.");
    }
    setBusy(false);
    setConfirm(null);
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      setError("Couldn't copy the link. Copy it from the address bar instead.");
    }
  };

  let title;
  let intro;
  if (CLOSED[lesson.status]) [title, intro] = CLOSED[lesson.status];
  else if (pending) {
    title = "Request sent";
    intro = `The time is held for you while ${tutor} confirms. Check this page for their answer, since we can't email you.`;
  } else if (live.length) {
    title = lesson.weekly && lesson.status === "accepted" ? "Your weekly lessons are confirmed" : "Your lesson is confirmed";
    intro = lesson.status === "cancelled" ? "Your weekly lessons have ended. These last ones are still booked." : `With ${tutor}.`;
  } else if (lesson.status === "cancelled" || cancelled.length) {
    title = lesson.weekly ? "These lessons have ended" : "This lesson is cancelled";
    intro = "If you added it to your calendar, remove it there too.";
  } else {
    title = "No upcoming lessons";
    intro = `Contact ${tutor} or use their booking link to book again.`;
  }

  const shown = showAll ? live : live.slice(0, 6);
  return (
    <Shell title={title}>
      <p className="text-[15px] text-slate-600">{intro}</p>
      {error && <p role="alert" className="mt-4 text-[14px]" style={{ color: "#B91C1C" }}>{error}</p>}

      {live.length > 0 && (
        <>
          <p className="mt-6 text-[13px]" style={{ color: "var(--sage)" }}>
            For {lesson.name}. Times are {zoneCity(zone)} time.
          </p>
          <ul className="mt-2 border-t" style={{ borderColor: "var(--paper-line)" }}>
            {(pending ? live.slice(0, 1) : shown).map((l) => (
              <li key={l.id} className="py-4 border-b" style={{ borderColor: "var(--paper-line)" }}>
                <div className="text-[16px] font-medium" style={{ color: "var(--ink-graphite)" }}>
                  {pending && lesson.weekly && "Weekly from "}
                  {formatLesson(l.starts_at, l.ends_at, zone)}
                </div>
                {myZone && zonesDiffer(l.starts_at, zone, myZone) && (
                  <div className="text-[13.5px] text-slate-600">Your time: {formatLesson(l.starts_at, l.ends_at, myZone)}</div>
                )}
                {!pending && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-5 text-[14px]">
                    <a
                      className="accent-link inline-flex items-center h-9"
                      target="_blank"
                      rel="noopener noreferrer"
                      href={googleCalendarUrl({ title: `Tutoring with ${tutor}`, startsAt: l.starts_at, endsAt: l.ends_at })}
                    >
                      Google Calendar
                    </a>
                    <a className="accent-link inline-flex items-center h-9" href={`/lesson/${token}/calendar.ics?lesson=${l.id}`}>iCal</a>
                    {canCancel(l) ? (
                      <button
                        type="button"
                        className="h-9"
                        style={{ color: "#B91C1C" }}
                        onClick={() => setConfirm({
                          id: l.id,
                          title: lesson.weekly ? "Skip this lesson?" : "Cancel this lesson?",
                          body: `${formatLesson(l.starts_at, l.ends_at, zone)}. We'll let ${tutor} know.`,
                          label: lesson.weekly ? "Skip lesson" : "Cancel lesson",
                        })}
                      >
                        {lesson.weekly ? "Skip" : "Cancel"}
                      </button>
                    ) : (
                      <span className="text-slate-500">To cancel, contact {tutor}</span>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {!pending && live.length > 6 && (
            <button type="button" className="mt-3 h-9 text-[14px]" style={{ color: "var(--accent)" }} onClick={() => setShowAll(!showAll)}>
              {showAll ? "Show fewer" : `Show all ${live.length} upcoming lessons`}
            </button>
          )}
          {lesson.skipped.length > 0 && (
            <p className="mt-3 text-[13.5px] text-slate-600">
              No lesson on {lesson.skipped.slice(0, 6).map((d) => formatDate(d)).join(", ")}
              {lesson.skipped.length > 6 && ` and ${lesson.skipped.length - 6} more weeks`}.
            </p>
          )}

          <div className="mt-7 flex flex-wrap gap-2.5">
            <Button variant="outline" icon="copy" onClick={copyLink}>{copied ? "Link copied" : "Copy link to this page"}</Button>
            {!pending && live.length > 1 && (
              <a href={`/lesson/${token}/calendar.ics`}><Button variant="outline" icon="calendar">Add all to iCal</Button></a>
            )}
            {pending && (
              <Button variant="outline" onClick={() => setConfirm({ id: null, title: "Withdraw this request?", body: "The time will be open to other students again.", label: "Withdraw request" })}>
                Withdraw request
              </Button>
            )}
            {!pending && lesson.weekly && lesson.status === "accepted" && (
              <Button variant="outline" onClick={() => setConfirm({
                id: null,
                title: "End your weekly lessons?",
                body: `Every upcoming lesson will be cancelled, except any within ${lesson.cancel_notice_hours} hours. We'll let ${tutor} know.`,
                label: "End weekly lessons",
              })}>
                End weekly lessons
              </Button>
            )}
          </div>
          <p className="mt-4 text-[13px] text-slate-500">
            Keep this link. It&apos;s the only way back to {pending ? "your request" : "your lessons"}, and anyone who has it can cancel. This browser will remember it too.
          </p>
        </>
      )}

      <div className="mt-12 pt-6 border-t text-[14px] text-slate-600" style={{ borderColor: "var(--paper-line)" }}>
        Need help in another subject? <a href="/browse" className="accent-link">Browse verified tutors on MatchTutor</a>
      </div>

      {confirm && (
        <ConfirmModal
          title={confirm.title}
          body={confirm.body}
          confirmLabel={confirm.label}
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={cancel}
        />
      )}
    </Shell>
  );
}

function Shell({ title, children }) {
  return (
    <main className="max-w-[640px] mx-auto px-6 py-14 sm:py-20 min-h-[60vh]">
      <h1 className="text-[32px] leading-tight mb-3" style={{ color: "var(--ink-graphite)", fontWeight: 300, letterSpacing: "-0.02em" }}>{title}</h1>
      {children}
    </main>
  );
}
