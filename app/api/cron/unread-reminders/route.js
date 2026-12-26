import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { notifyUser } from "@/lib/notifications";
import { unreadReminderEmail } from "@/lib/email/send";
import { absUrl } from "@/lib/site";
import { groupRemindersByTutor, reminderPath } from "@/lib/messageReminders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Daily Vercel Cron job (vercel.json): remind tutors about student messages
// that have sat unread for 7 days. claim_unread_message_reminders (0089)
// picks and stamps the stale conversations (one reminder per unread streak);
// this route groups them by tutor and sends one notifyUser per tutor.
//
// Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. Without the secret
// configured the route refuses everything, so it can never run unauthenticated.
export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY unset." }, { status: 500 });
  }

  const { data: rows, error } = await admin.rpc("claim_unread_message_reminders");
  if (error) {
    console.error("[cron/unread-reminders] claim failed:", error);
    return NextResponse.json({ error: "Claim failed." }, { status: 500 });
  }

  const groups = groupRemindersByTutor(rows);
  let tutorsNotified = 0;

  for (const group of groups) {
    try {
      // Name the student only when there is one thread to talk about.
      let studentName = null;
      if (group.count === 1 && group.studentIds[0]) {
        const { data: student } = await admin
          .from("profiles")
          .select("full_name")
          .eq("id", group.studentIds[0])
          .maybeSingle();
        studentName = student?.full_name?.trim().split(/\s+/)[0] || null;
      }

      const title =
        group.count === 1
          ? `${studentName || "A student"} is waiting to hear from you`
          : `${group.count} students are waiting to hear from you`;
      const body =
        group.count === 1
          ? "You have an unread message that is over a week old."
          : `You have ${group.count} unread conversations that are over a week old.`;

      const result = await notifyUser(admin, group.tutorId, {
        type: "message_reminder",
        title,
        body,
        email: {
          subject: title,
          html: unreadReminderEmail({
            count: group.count,
            studentName,
            ctaUrl: absUrl(reminderPath(group)),
          }),
        },
      });
      if (result.ok) tutorsNotified += 1;
    } catch (err) {
      console.error("[cron/unread-reminders] notify failed for", group.tutorId, err);
    }
  }

  return NextResponse.json({ claimed: rows?.length ?? 0, tutorsNotified });
}
