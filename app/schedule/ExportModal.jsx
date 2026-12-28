"use client";
import { Button } from "@/components/ui";
import { calendarFeedLinks } from "@/lib/bookingCalendar";
import { CopyButton, Modal, TextButton, rule } from "./parts";

// The whole schedule in the tutor's own calendar (0093): a link that keeps
// itself up to date, or a one-time file.
export function ExportModal({ data, origin, ask, act, tell, onClose }) {
  const links = calendarFeedLinks(origin, data.settings.calendar_token);

  const reset = () => {
    onClose();
    ask({
      title: "Reset your calendar link?",
      body: "Calendars using the old link will stop updating. You'll need to add the new link to each one.",
      label: "Reset link",
      run: async () => {
        if ((await act("reset_calendar_link")) !== undefined) {
          tell("Calendar link reset", "The old link no longer works. Open Export calendar to add the new one.", false);
        }
      },
    });
  };

  return (
    <Modal title="Export calendar" onClose={onClose}>
      <p className="text-[14.5px] text-slate-700">Includes your accepted lessons, from the last 90 days onwards.</p>

      <h3 className="mt-5 text-[15px] font-medium text-slate-800">Keep your calendar up to date</h3>
      <p className="mt-1 text-[14px] text-slate-600">
        Add this once, and new or cancelled lessons will carry over. Changes can take several hours to appear.
      </p>
      <div className="mt-3 flex flex-wrap gap-2.5">
        <a href={links.google} target="_blank" rel="noopener noreferrer"><Button variant="outline">Google Calendar</Button></a>
        <a href={links.apple}><Button variant="outline">Apple Calendar</Button></a>
        <CopyButton text={links.feed} label="Copy link" />
      </div>
      <p className="mt-3 text-[13px] text-slate-500">
        For Outlook and other apps, copy the link and choose &quot;Subscribe from web&quot; or &quot;Add by URL&quot;. Any lessons you added
        one at a time will show twice.
      </p>

      <div className="mt-5 pt-5 border-t" style={rule}>
        <h3 className="text-[15px] font-medium text-slate-800">Download a copy</h3>
        <p className="mt-1 mb-3 text-[14px] text-slate-600">An .ics file of your lessons as they are now. Later changes won&apos;t carry over.</p>
        <a href={links.download}><Button variant="outline" icon="calendar">Download file</Button></a>
      </div>

      <div className="mt-5 pt-4 border-t" style={rule}>
        <p className="text-[13px] text-slate-500">Keep the link private. Anyone who has it can see your lesson times and students&apos; names.</p>
        <TextButton onClick={reset}>Reset link</TextButton>
      </div>
    </Modal>
  );
}
