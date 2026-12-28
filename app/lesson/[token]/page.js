import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLessonPage } from "@/lib/supabase/bookings";
import { LessonClient } from "./LessonClient";
import { OwnLinkBanner } from "@/app/book/[token]/OwnLinkBanner";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Your lesson",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

// A student's private page for one booking (0090): status, calendar, cancel.
export default async function LessonPage({ params }) {
  const lesson = await getLessonPage(createSupabaseAdminClient(), params.token);
  return (
    <>
      {/* Only a booking that exists can be the signed-in tutor's own. */}
      {lesson && <OwnLinkBanner kind="lesson" link={params.token} />}
      <LessonClient token={params.token} lesson={lesson} now={new Date().toISOString()} />
    </>
  );
}
