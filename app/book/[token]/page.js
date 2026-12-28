import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getBookingPage } from "@/lib/supabase/bookings";
import { BookingClient } from "./BookingClient";
import { OwnLinkBanner } from "./OwnLinkBanner";

export const dynamic = "force-dynamic";
// no-referrer: the URL is the key to the tutor's calendar.
export const metadata = {
  title: "Book a lesson",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

// A tutor's private booking page (0090). No account needed, and outside the
// middleware matcher. The token is checked in SQL by get_booking_page.
export default async function BookPage({ params }) {
  const page = await getBookingPage(createSupabaseAdminClient(), params.token);
  if (!page) {
    return (
      <Notice title="This booking link doesn't work">
        Your tutor may have made a new one. Ask them to send you their latest link.
      </Notice>
    );
  }
  if (!page.accepting) {
    return (
      <>
        <OwnLinkBanner link={params.token} paused />
        <Notice title={`${page.tutor_name ?? "This tutor"} isn't taking bookings right now`}>
          Lessons you have already booked are not affected. Contact your tutor to arrange a time.
        </Notice>
      </>
    );
  }
  return (
    <>
      <OwnLinkBanner link={params.token} />
      <BookingClient link={params.token} page={page} now={new Date().toISOString()} />
    </>
  );
}

function Notice({ title, children }) {
  return (
    <main className="max-w-[560px] mx-auto px-6 py-24 min-h-[60vh]">
      <h1 className="text-[30px]" style={{ color: "var(--ink-graphite)", fontWeight: 300, letterSpacing: "-0.02em" }}>{title}</h1>
      <p className="mt-3 text-[15px] text-slate-600">{children}</p>
    </main>
  );
}
