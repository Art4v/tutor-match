"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getMySchedule } from "@/lib/supabase/bookings";

// Tells a signed-in tutor that the page they opened is their own: their booking
// page (kind "booking", `link` is the booking link token) or one of their
// students' lesson pages (kind "lesson", `link` is the lesson token, checked by
// is_my_lesson_token, 0092). The tutor's own client answers it, so the public
// page never says whose link it is. Signed-out visitors make no request, and
// any failure simply shows nothing.
export function OwnLinkBanner({ link, paused, kind = "booking" }) {
  const [own, setOwn] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data } = await supabase.auth.getSession();
      if (!data?.session) return;
      if (kind === "lesson") {
        const { data: mine, error } = await supabase.rpc("is_my_lesson_token", { p_lesson_token: link });
        if (live && !error) setOwn(mine === true);
        return;
      }
      const now = new Date().toISOString();
      const mine = await getMySchedule(supabase, now, now);
      if (live) setOwn(mine?.settings?.link_token === link);
    })().catch(() => {});
    return () => { live = false; };
  }, [link, kind]);

  if (!own) return null;
  return (
    // Matches the width of the page below it, so the banner lines up.
    <div className={kind === "lesson" ? "max-w-[640px] mx-auto px-6 pt-6" : "max-w-[960px] mx-auto px-4 sm:px-6 pt-6"}>
      <div
        role="status"
        className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-[14px]"
        style={{ background: "var(--accent-soft)", border: "1px solid var(--accent-line)", borderRadius: 8, color: "var(--ink-graphite)" }}
      >
        <span className="flex flex-1 basis-[260px] items-start gap-2.5">
          <span className="mt-[3px] shrink-0" style={{ color: "var(--accent)" }}><Icon name="calendar" size={16} /></span>
          <span>
            {kind === "lesson" ? (
              <>
                <span className="font-medium">{"This is your student's lesson page."}</span>{" "}
                {"It's what they see from their lesson link. Cancelling a lesson here cancels it for real."}
              </>
            ) : (
              <>
                <span className="font-medium">This is your own booking page.</span>{" "}
                {paused
                  ? "Bookings are paused, so this is what students see. You can turn them back on in your schedule settings."
                  : "It's what students see when you share your link. Any request you send from here is real."}
              </>
            )}
          </span>
        </span>
        <Link href="/schedule" className="accent-link shrink-0 font-medium">Open my schedule</Link>
      </div>
    </div>
  );
}
