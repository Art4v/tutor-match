// ============================================================================
// Transactional email sender (SERVER-ONLY) — Resend HTTP API.
// ----------------------------------------------------------------------------
// The app's auth emails are sent by Supabase over Resend SMTP (configured in the
// dashboard). This is the ONE place the app itself sends mail — the verification
// admin notice + the tutor's notification emails. It calls Resend's HTTP API
// directly (no SDK) with RESEND_API_KEY.
//
// If RESEND_API_KEY is unset (local dev), sendEmail() is a no-op that logs the
// message to the server console, so the verification flow can be exercised end
// to end without configuring mail. EMAIL_FROM must be a verified Resend domain
// address or Resend only delivers to your own account email.
//
// The local dev server (`npm run dev`, NODE_ENV=development) never sends, even
// with RESEND_API_KEY set: .env points at the dev database, whose accounts are
// copies of real users, so a test action would email a real person. It logs
// instead. Set EMAIL_IN_DEV=1 to send from the dev server on purpose.
// ============================================================================

const RESEND_URL = "https://api.resend.com/emails";
const DEFAULT_FROM = "MatchTutor <onboarding@resend.dev>";

/**
 * Send one email. Returns { ok, skipped?, error? }. Never throws — a mail
 * failure must not break the request that triggered it (the DB state is already
 * committed by the time we email).
 *
 * `replyTo` is optional: when set, the recipient's "Reply" goes there instead of
 * EMAIL_FROM. Used by the bug-report route so the team can reply straight to the
 * reporter.
 */
export async function sendEmail({ to, subject, html, replyTo }) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM || DEFAULT_FROM;

  if (!apiKey) {
    console.log(`[email] RESEND_API_KEY unset — would send to ${to}: "${subject}"`);
    return { ok: true, skipped: true };
  }
  if (process.env.NODE_ENV === "development" && process.env.EMAIL_IN_DEV !== "1") {
    console.log(`[email] dev server, not sent (EMAIL_IN_DEV=1 to send), would send to ${to}: "${subject}"`);
    return { ok: true, skipped: true };
  }

  try {
    const res = await fetch(RESEND_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ from, to, subject, html, ...(replyTo ? { reply_to: replyTo } : {}) }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error(`[email] Resend failed (${res.status}) sending to ${to}: ${detail}`);
      return { ok: false, error: `Resend ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    console.error(`[email] Resend threw sending to ${to}:`, err);
    return { ok: false, error: String(err) };
  }
}

// ── Templates ────────────────────────────────────────────────────────────────
// Minimal inline-styled HTML so they render in any client without a stylesheet.

// Brand font stack. General Sans is Fontshare-hosted and no mail client will
// load it, so these deliberately use the system sans stack rather than a web
// font — the wordmark below is live text for the same reason (an image would
// need hosting and breaks with images-off).
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

// Teal palette, mirroring app/globals.css :root. Named here rather than inlined
// per template so a retint is one edit — the templates below must not hardcode
// colours (a stray warm-cream border survived an earlier sweep exactly that way).
const HEADING = "#014848"; // --ink-graphite
const ACCENT = "#016764"; // --accent
const BODY = "#33514F"; // --ink-muted
const MUTED = "#6B8A88"; // --sage
const LINE = "#E7EDEC"; // --paper-line
const PANEL = "#F7FBFB"; // --desk

// Split-colour "MatchTutor" wordmark as text.
const wordmark = (size = 22) => `
  <div style="font-family:${SANS};font-size:${size}px;font-weight:500;letter-spacing:-0.01em;margin-bottom:18px;">
    <span style="color:${HEADING};">Match</span><span style="color:${ACCENT};">Tutor</span>
  </div>`;

// The one heading style every template uses. No light weight exists in the
// system sans stack, so headings are 500 here rather than the site's 300.
const heading = (text) => `
  <h2 style="font-size:22px;font-weight:500;letter-spacing:-0.02em;color:${HEADING};margin:0 0 10px;">${text}</h2>`;

const wrap = (inner) => `
  <!doctype html>
  <html>
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    </head>
    <body style="margin:0;padding:0;background:#FFFFFF;">
      <div style="font-family:${SANS};max-width:520px;margin:0 auto;padding:24px 16px;color:#001E1E;">
        ${wordmark()}
        ${inner}
        <p style="font-size:13px;color:${MUTED};margin-top:28px;">MatchTutor</p>
      </div>
    </body>
  </html>`;

// The href is escaped like any other interpolated value: several links are
// built from request data, and an unescaped quote would end the attribute.
const button = (href, label) => `
  <a href="${escapeHtml(href)}" style="display:inline-block;background:${ACCENT};color:#fff;text-decoration:none;font-weight:500;font-size:14px;padding:11px 20px;border-radius:10px;">${label}</a>`;

/** Sent to a brand-new user once their account is confirmed (see lib/notifications.js → sendWelcomeIfNeeded). */
export function welcomeEmail({ name, ctaUrl }) {
  return wrap(`
    ${heading("Welcome to MatchTutor 👋")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Hi ${escapeHtml(name || "there")}, your account is all set. Browse tutors to find the
      right match for you or your child on MatchTutor.
    </p>
    ${ctaUrl ? `<div style="margin:22px 0;">${button(ctaUrl, "Browse tutors")}</div>` : ""}
  `);
}

/**
 * A plain-text announcement (a new feature) as an email: one <p> per entry of
 * `paragraphs`, line breaks kept, and a paragraph that is only a URL becomes a
 * link. Sent with notifyUser's `category: "feature"`.
 */
export function announcementEmail({ paragraphs = [] }) {
  const style = `font-size:14px;line-height:1.55;color:${BODY};`;
  return wrap(
    paragraphs
      .map((text) => {
        const safe = escapeHtml(text);
        const inner = /^https:\/\/\S+$/.test(text)
          ? `<a href="${safe}" style="color:${ACCENT};text-decoration:underline;">${safe}</a>`
          : safe.replace(/\n/g, "<br />");
        return `<p style="${style}">${inner}</p>`;
      })
      .join("\n")
  );
}

/** Sent to a message recipient (student or tutor) when the other party messages them. */
export function messageEmail({ senderName, ctaUrl }) {
  return wrap(`
    ${heading("New message")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      You have a new message from <span style="font-weight:500;">${escapeHtml(senderName || "someone")}</span> on MatchTutor.
    </p>
    ${ctaUrl ? `<div style="margin:22px 0;">${button(ctaUrl, "Open conversation")}</div>` : ""}
  `);
}

/**
 * Sent to a tutor whose student messages have sat unread for 7 days (daily
 * cron, 0089). One email per tutor however many threads are stale.
 */
export function unreadReminderEmail({ count, studentName, ctaUrl }) {
  const line =
    count > 1
      ? `You have <span style="font-weight:500;">${count} unread conversations</span> on MatchTutor that are over a week old.`
      : `You have an unread message from <span style="font-weight:500;">${escapeHtml(studentName || "a student")}</span> on MatchTutor that is over a week old.`;
  return wrap(`
    ${heading(count > 1 ? "Students are waiting to hear from you" : "A student is waiting to hear from you")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">${line}</p>
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      A quick reply, even to say you're fully booked, helps them find the right tutor sooner.
    </p>
    ${ctaUrl ? `<div style="margin:22px 0;">${button(ctaUrl, "Open messages")}</div>` : ""}
  `);
}

/** Sent to a tutor when a student asks for one or more lesson times (0090, 0091). `times` is a list of display strings. */
export function bookingRequestEmail({ studentName, times, ctaUrl }) {
  const many = times.length > 1;
  return wrap(`
    ${heading(many ? `${times.length} new lesson requests` : "New lesson request")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      <span style="font-weight:500;">${escapeHtml(studentName)}</span> asked for ${many ? "these times" : "this time"}:<br />
      <span style="font-weight:500;">${times.map(escapeHtml).join("<br />")}</span>
    </p>
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      ${many ? "The times are held for them until you accept or decline each one." : "The time is held for them until you accept or decline."} They haven't given an email address,
      so your schedule gives you a message to send them once you've answered.
    </p>
    <div style="margin:22px 0;">${button(ctaUrl, "Open my schedule")}</div>
  `);
}

/** Sent to a tutor when a student cancels, withdraws or ends a booking (0090). */
export function bookingCancelledEmail({ title, detail, ctaUrl }) {
  return wrap(`
    ${heading(escapeHtml(title))}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">${escapeHtml(detail)}</p>
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      If you added it to your own calendar, remember to remove it there too.
    </p>
    <div style="margin:22px 0;">${button(ctaUrl, "Open my schedule")}</div>
  `);
}

/** Sent to every unmuted admin (lib/admin/alerts.js) on a new request. */
export function adminRequestEmail({ tutorName, approveUrl, profileUrl }) {
  return wrap(`
    ${heading("New verification request")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      <span style="font-weight:500;">${escapeHtml(tutorName || "A tutor")}</span> has requested to have their account verified.
      Review their profile, then approve if everything checks out.
    </p>
    ${profileUrl ? `<p style="font-size:14px;margin:14px 0;"><a href="${profileUrl}" style="color:${ACCENT};">View their public profile →</a></p>` : ""}
    <div style="margin:22px 0;">${button(approveUrl, "Review")}</div>
    <p style="font-size:12px;color:${MUTED};">The link opens the request in the admin dashboard (sign in as an admin). Nothing changes until you choose there.</p>
  `);
}

/** Sent to the tutor when their request is received. */
export function userRequestedEmail({ name }) {
  return wrap(`
    ${heading("We've got your verification request")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Hi ${escapeHtml(name || "there")}, thanks for requesting verification. Our team will review
      your profile shortly, and we'll email you again as soon as it's approved.
    </p>
  `);
}

/** Sent to the tutor when an admin approves them. */
export function userApprovedEmail({ name, reason, profileUrl }) {
  return wrap(`
    ${heading("You're verified ✓")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Congratulations ${escapeHtml(name || "")}! Your MatchTutor profile now shows the verified badge
      and ranks higher in search results.
    </p>
    ${reasonNote(reason)}
    ${profileUrl ? `<div style="margin:22px 0;">${button(profileUrl, "View your profile")}</div>` : ""}
  `);
}

/** Sent to the tutor when an admin approves them with the marks verified seal (0083). */
export function userApprovedWithMarksEmail({ name, reason, profileUrl }) {
  return wrap(`
    ${heading("You're verified, marks included ✓")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Congratulations ${escapeHtml(name || "")}! Your MatchTutor profile is now verified and shows the
      marks verified seal, which tells families we have checked the marks you list. The seal appears
      in place of the verified badge, and you rank at the top of search results. Any supporting
      documents you sent us have been deleted.
    </p>
    ${reasonNote(reason)}
    ${profileUrl ? `<div style="margin:22px 0;">${button(profileUrl, "View your profile")}</div>` : ""}
  `);
}

/** Sent to every unmuted admin when a verified tutor asks for the marks verified seal (0083). */
export function adminMarksRequestEmail({ tutorName, reviewUrl, profileUrl }) {
  return wrap(`
    ${heading("New marks verification request")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      <span style="font-weight:500;">${escapeHtml(tutorName || "A tutor")}</span> is already verified and has asked
      for the marks verified seal. Check their supporting documents against the marks on their profile.
    </p>
    ${profileUrl ? `<p style="font-size:14px;margin:14px 0;"><a href="${profileUrl}" style="color:${ACCENT};">View their public profile →</a></p>` : ""}
    <div style="margin:22px 0;">${button(reviewUrl, "Review")}</div>
    <p style="font-size:12px;color:${MUTED};">The link opens the request in the admin dashboard (sign in as an admin). Nothing changes until you choose there.</p>
  `);
}

/** Sent to the tutor when their marks verification request is received. */
export function userMarksRequestedEmail({ name }) {
  return wrap(`
    ${heading("We've got your marks verification request")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Hi ${escapeHtml(name || "there")}, thanks for sending your supporting documents. Our team will check
      them against the marks on your profile, and we'll email you as soon as there is a decision.
      Your profile stays listed as normal in the meantime.
    </p>
  `);
}

/** Sent to the tutor when an admin grants the marks verified seal. */
export function userMarksGrantedEmail({ name, reason, profileUrl }) {
  return wrap(`
    ${heading("Your marks are verified ✓")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Congratulations ${escapeHtml(name || "")}! Your profile now shows the marks verified seal in place of
      your verified badge, and you rank at the top of search results. Any supporting documents you
      sent us have been deleted.
    </p>
    ${reasonNote(reason)}
    ${profileUrl ? `<div style="margin:22px 0;">${button(profileUrl, "View your profile")}</div>` : ""}
  `);
}

/** Sent to the tutor when an admin declines their marks verification request. */
export function userMarksDeclinedEmail({ name, reason, profileUrl, hasDocuments = false }) {
  return wrap(`
    ${heading("Marks verification not approved")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Hi ${escapeHtml(name || "there")}, an admin looked at your request and couldn't confirm your marks
      this time. You are still verified and your profile is listed exactly as before. You're welcome
      to add clearer documents and ask again whenever you're ready.
      ${hasDocuments ? "Your supporting documents are saved for your next request, and you can remove them from your profile at any time." : ""}
    </p>
    ${reasonNote(reason)}
    ${profileUrl ? `<div style="margin:22px 0;">${button(profileUrl, "Open your profile")}</div>` : ""}
  `);
}

/** Sent to the tutor when an admin removes the marks verified seal. */
export function userMarksRevokedEmail({ name, reason, profileUrl }) {
  return wrap(`
    ${heading("Marks verified seal removed")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Hi ${escapeHtml(name || "there")}, an admin has removed the marks verified seal from your profile.
      You are still verified and your profile is still listed. You can send supporting documents
      from your profile to ask for the seal again.
    </p>
    ${reasonNote(reason)}
    ${profileUrl ? `<div style="margin:22px 0;">${button(profileUrl, "Open your profile")}</div>` : ""}
  `);
}

/** Sent to the tutor when an admin removes their verification, seal included (0094). */
export function userVerificationRemovedEmail({ name, reason, profileUrl }) {
  return wrap(`
    ${heading("Verification removed")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Hi ${escapeHtml(name || "there")}, an admin has removed the verification from your MatchTutor
      profile, so it no longer shows a badge or appears in search results. Your account and everything
      on your profile are unchanged, but any profile changes that were not yet approved have been
      discarded. You can update your profile and request verification again at any time.
    </p>
    ${reasonNote(reason)}
    ${profileUrl ? `<div style="margin:22px 0;">${button(profileUrl, "Open your profile")}</div>` : ""}
  `);
}

/** Sent to the tutor when an admin rejects their verification request. */
export function userRejectedEmail({ name, reason, profileUrl, hasDocuments = false }) {
  return wrap(`
    ${heading("Verification not approved")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Hi ${escapeHtml(name || "there")}, an admin reviewed your profile and couldn't verify your
      account this time. This often just means a few details need filling in. Update your profile
      and you're welcome to request another review whenever you're ready.
      ${hasDocuments ? "Your supporting documents are saved for your next request, and you can remove them from your profile at any time." : ""}
    </p>
    ${reasonNote(reason)}
    ${profileUrl ? `<div style="margin:22px 0;">${button(profileUrl, "Update your profile")}</div>` : ""}
  `);
}

/** Human labels for report categories (keep in sync with 0059 CHECK + ReportModal). */
const REPORT_CATEGORY_LABELS = {
  harassment: "Harassment or abuse",
  spam: "Spam",
  inappropriate: "Inappropriate content",
  scam: "Scam or fraud",
  other: "Other",
  inappropriate_review: "Inappropriate review",
};

/** Sent to the admin when a user files a report. Links to the review page. */
export function adminReportEmail({ reporterName, reportedName, category, details, reviewUrl, kind = "conversation" }) {
  const categoryLabel = REPORT_CATEGORY_LABELS[category] || "Other";
  const aboutAReview = kind === "review";
  return wrap(`
    ${heading(aboutAReview ? "A review was reported" : "New user report")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      <span style="font-weight:500;">${escapeHtml(reporterName || "A user")}</span> reported
      ${aboutAReview
        ? `a review written by <span style="font-weight:500;">${escapeHtml(reportedName || "another user")}</span>`
        : `<span style="font-weight:500;">${escapeHtml(reportedName || "another user")}</span>`} on MatchTutor.
    </p>
    <div style="font-size:14px;background:${PANEL};border:1px solid ${LINE};border-radius:10px;padding:14px 16px;margin:14px 0;">
      <div><span style="font-weight:500;">Reason:</span> ${escapeHtml(categoryLabel)}</div>
      ${details ? `<div style="margin-top:8px;white-space:pre-wrap;">${escapeHtml(details)}</div>` : ""}
    </div>
    <div style="margin:22px 0;">${button(reviewUrl, "Review report")}</div>
    <p style="font-size:12px;color:${MUTED};">${aboutAReview
      ? "The link opens a page showing the review, where you can remove it, disable the account that wrote it, or dismiss the report."
      : "The link opens a review page with the full conversation, where you can disable either account or dismiss the report."} Nothing changes until you choose there.</p>
  `);
}

/**
 * Sent to the reporter confirming their report was received. The copy branches
 * on kind because only a conversation report blocks anyone — a review report
 * deliberately does not, so promising a block here would be false.
 */
export function reportReceivedEmail({ name, kind = "conversation" }) {
  const aboutAReview = kind === "review";
  return wrap(`
    ${heading("We've received your report")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Hi ${escapeHtml(name || "there")}, thanks for letting us know. ${aboutAReview
        ? "Our team will take a look at that review and decide whether it should stay up."
        : "We've blocked this person for you and our team will review the conversation. You won't hear from them again in the meantime."}
    </p>
  `);
}

// ---------------------------------------------------------------------------
// Reviews (0057). A student's review is invisible until an admin approves it
// from the link in adminReviewEmail below.
// ---------------------------------------------------------------------------

/** Rating as text. No mail client will load the site's icon set, so glyphs it is. */
const stars = (n) => {
  const filled = Math.max(0, Math.min(5, Math.round(Number(n) || 0)));
  return "★".repeat(filled) + "☆".repeat(5 - filled);
};

/** Sent to the admin on every new or edited review. Links to the moderation page. */
export function adminReviewEmail({ studentName, tutorName, rating, body, reviewUrl }) {
  return wrap(`
    ${heading("New review to approve")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      <span style="font-weight:500;">${escapeHtml(studentName || "A student")}</span> reviewed
      <span style="font-weight:500;">${escapeHtml(tutorName || "a tutor")}</span> on MatchTutor.
      It stays hidden until you approve it.
    </p>
    <div style="font-size:14px;background:${PANEL};border:1px solid ${LINE};border-radius:10px;padding:14px 16px;margin:14px 0;">
      <div><span style="font-weight:500;">Rating:</span> <span style="color:${ACCENT};letter-spacing:2px;">${stars(rating)}</span> ${escapeHtml(String(rating ?? ""))}/5</div>
      ${body ? `<div style="margin-top:8px;white-space:pre-wrap;">${escapeHtml(body)}</div>` : `<div style="margin-top:8px;color:${MUTED};">No written review.</div>`}
    </div>
    <div style="margin:22px 0;">${button(reviewUrl, "Review")}</div>
    <p style="font-size:12px;color:${MUTED};">The link opens the review in the admin dashboard (sign in as an admin). Nothing changes until you choose there.</p>
  `);
}

/** Sent to the student the moment they leave a review. */
export function reviewReceivedEmail({ name, tutorName }) {
  return wrap(`
    ${heading("Thanks for leaving a review")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Hi ${escapeHtml(name || "there")}, thanks for reviewing
      <span style="font-weight:500;">${escapeHtml(tutorName || "your tutor")}</span>.
      Every review is checked by our team before it goes live, so it may take a little while to
      appear on their profile. We'll email you once it does.
    </p>
  `);
}

/** Sent to the student when an admin approves their review. */
export function reviewApprovedEmail({ name, tutorName, profileUrl }) {
  return wrap(`
    ${heading("Your review is now live")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Hi ${escapeHtml(name || "there")}, your review of
      <span style="font-weight:500;">${escapeHtml(tutorName || "your tutor")}</span> has been approved
      and now appears on their profile. Thanks for helping other students choose.
    </p>
    ${profileUrl ? `<div style="margin:22px 0;">${button(profileUrl, "View the profile")}</div>` : ""}
  `);
}

/** Sent to the student when an admin rejects their review. They can edit and resubmit. */
export function reviewRejectedEmail({ name, tutorName, reason, profileUrl }) {
  return wrap(`
    ${heading("Your review wasn't published")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Hi ${escapeHtml(name || "there")}, our team read your review of
      <span style="font-weight:500;">${escapeHtml(tutorName || "your tutor")}</span> and couldn't publish
      it this time. This usually means something in it fell outside our guidelines. You're welcome to
      edit it, which sends it back to us for another look.
    </p>
    ${reasonNote(reason)}
    ${profileUrl ? `<div style="margin:22px 0;">${button(profileUrl, "Edit your review")}</div>` : ""}
  `);
}

/** Sent to the tutor when a review of them is published. */
export function newReviewEmail({ name, rating, profileUrl }) {
  return wrap(`
    ${heading("You have a new review")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Hi ${escapeHtml(name || "there")}, a student left you a
      <span style="color:${ACCENT};letter-spacing:2px;">${stars(rating)}</span> review on MatchTutor,
      and it's now showing on your profile.
    </p>
    ${profileUrl ? `<div style="margin:22px 0;">${button(profileUrl, "View your profile")}</div>` : ""}
  `);
}

/** Sent to the team inbox (matchtutoraustralia@gmail.com) when someone files a bug report. */
export function bugReportEmail({ name, email, message }) {
  return wrap(`
    ${heading("New bug report")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      <span style="font-weight:500;">${escapeHtml(name || "Someone")}</span> submitted a bug report through the site.
    </p>
    <div style="font-size:14px;background:${PANEL};border:1px solid ${LINE};border-radius:10px;padding:14px 16px;margin:14px 0;">
      <div><span style="font-weight:500;">From:</span> ${escapeHtml(name || "(no name)")}</div>
      <div style="margin-top:4px;"><span style="font-weight:500;">Email:</span> <a href="mailto:${escapeHtml(email)}" style="color:${ACCENT};">${escapeHtml(email)}</a></div>
      <div style="margin-top:8px;white-space:pre-wrap;">${escapeHtml(message)}</div>
    </div>
    <p style="font-size:12px;color:${MUTED};">Reply to this email to respond to ${escapeHtml(name || "the reporter")} directly.</p>
  `);
}

// ---------------------------------------------------------------------------
// Profile revisions (0072). A verified tutor's profile changes stay in a draft
// until an admin approves them from the link in adminProfileRevisionEmail.
// ---------------------------------------------------------------------------

/** Sent to the admin when a verified tutor submits (or resends) profile changes. */
export function adminProfileRevisionEmail({ tutorName, changes = [], reviewUrl, previewUrl, profileUrl, resent = false }) {
  const list = changes.length
    ? `<ul style="margin:8px 0 0;padding-left:18px;">${changes.map((c) => `<li style="margin:2px 0;">${escapeHtml(c)}</li>`).join("")}</ul>`
    : `<div style="margin-top:8px;color:${MUTED};">See the review page for details.</div>`;
  return wrap(`
    ${heading(resent ? "Profile changes still waiting for review" : "Profile changes to review")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      <span style="font-weight:500;">${escapeHtml(tutorName || "A tutor")}</span> wants to update their
      profile. Students keep seeing the current version until you approve the changes.
    </p>
    <div style="font-size:14px;background:${PANEL};border:1px solid ${LINE};border-radius:10px;padding:14px 16px;margin:14px 0;">
      <div style="font-weight:500;">What changed</div>
      ${list}
    </div>
    <div style="margin:22px 0;">${button(reviewUrl, "Review changes")}</div>
    <p style="font-size:13px;line-height:1.55;color:${BODY};">
      ${previewUrl ? `<a href="${previewUrl}" style="color:${ACCENT};">Preview the updated profile</a>` : ""}
      ${previewUrl && profileUrl ? " &middot; " : ""}
      ${profileUrl ? `<a href="${profileUrl}" style="color:${ACCENT};">Current public profile</a>` : ""}
    </p>
    <p style="font-size:12px;color:${MUTED};">The link opens the changes in the admin dashboard (sign in as an admin). Nothing changes until you choose there.</p>
  `);
}

/** Sent to the tutor when they submit changes for review. */
export function revisionSubmittedEmail({ name }) {
  return wrap(`
    ${heading("Your changes are in review")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Hi ${escapeHtml(name || "there")}, thanks for updating your profile. Our team checks changes to
      your profile before they go live. Students keep seeing your current profile until then,
      and we'll email you as soon as they've been reviewed.
    </p>
  `);
}

/** Sent to the tutor when an admin approves their changes. */
export function revisionApprovedEmail({ name, profileUrl }) {
  return wrap(`
    ${heading("Your profile changes are live")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Hi ${escapeHtml(name || "there")}, our team approved your changes and they now show on your public
      profile.
    </p>
    ${profileUrl ? `<div style="margin:22px 0;">${button(profileUrl, "View your profile")}</div>` : ""}
  `);
}

/** Sent to the tutor when an admin rejects their changes. They stay verified and can edit and resubmit. */
export function revisionRejectedEmail({ name, reason, profileUrl }) {
  return wrap(`
    ${heading("Your profile changes weren't approved")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Hi ${escapeHtml(name || "there")}, our team reviewed your profile changes and couldn't approve them
      this time. Students still see your current version.
    </p>
    ${reasonNote(reason)}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Your changes are saved as a draft, so you can adjust them and submit again, or discard them.
    </p>
    ${profileUrl ? `<div style="margin:22px 0;">${button(profileUrl, "Edit your draft")}</div>` : ""}
  `);
}

// Admin-managed tutors (0076, 0081, 0086). A tutor who joins through Quick join
// lets MatchTutor set up their profile; an admin publishes it, verified, and
// the tutor manages it from then on.
// ---------------------------------------------------------------------------

/** Sent to the admins when a tutor joins (or opts in) through Quick join. */
export function adminInvitedTutorEmail({ tutorName, reviewUrl, existing = false }) {
  return wrap(`
    ${heading(existing ? "A tutor asked us to manage their profile" : "New tutor joined through Quick join")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      <span style="font-weight:500;">${escapeHtml(tutorName || "A tutor")}</span>
      ${existing
        ? "has an existing profile and has asked MatchTutor to set it up. It is now hidden until an admin publishes it."
        : "has created an account and asked MatchTutor to set up their profile. It stays hidden until an admin publishes it."}
    </p>
    <div style="margin:22px 0;">${button(reviewUrl, "Open in the dashboard")}</div>
    <p style="font-size:12px;color:${MUTED};">Any documents, links and notes they send appear on the same page.</p>
  `);
}

/** Sent to the admins when a managed tutor takes their profile back. */
export function adminManagedOptOutEmail({ tutorName, userUrl }) {
  return wrap(`
    ${heading("A tutor stopped admin management")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      <span style="font-weight:500;">${escapeHtml(tutorName || "A tutor")}</span> turned off MatchTutor management
      of their profile before it was published. Admins can no longer edit it, and their note was deleted.
      Any documents and links they added stay with them for a future verification request.
    </p>
    ${userUrl ? `<div style="margin:22px 0;">${button(userUrl, "View the account")}</div>` : ""}
  `);
}

// A labelled, HTML-escaped note box (a tutor's or an admin's own words).
function noteBox(label, text) {
  return text
    ? `<div style="font-size:14px;background:${PANEL};border:1px solid ${LINE};border-radius:10px;padding:14px 16px;margin:14px 0;white-space:pre-wrap;"><span style="font-weight:500;">${label}</span> ${escapeHtml(text)}</div>`
    : "";
}

/** Sent to a managed tutor when an admin asks for more documentation (0086). */
export function managedDocumentsRequestedEmail({ name, message, profileUrl }) {
  return wrap(`
    ${heading("We need a few more documents")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Hi ${escapeHtml(name || "there")}, the MatchTutor team is setting up your profile and would like a
      little more from you. Sign in, add the files or links on your profile page, then press
      "Send to the team".
    </p>
    ${noteBox("What we need:", message)}
    ${profileUrl ? `<div style="margin:22px 0;">${button(profileUrl, "Add documents")}</div>` : ""}
    <p style="font-size:12px;color:${MUTED};">Only our team can see what you add, and it is deleted once your profile is published.</p>
  `);
}

/** Sent to a tutor when an admin publishes their managed profile (0086). */
export function managedTutorPublishedEmail({ name, reason, marks = false, profileUrl }) {
  return wrap(`
    ${heading("Your profile is live ✓")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Hi ${escapeHtml(name || "there")}, the MatchTutor team has finished setting up your profile and it is
      now public. ${marks
        ? "It shows the marks verified seal, which means we have checked and can fully support your marks."
        : "It shows the verified badge."}
    </p>
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      The profile is yours to manage from here. You can edit it at any time; because you are verified,
      your changes are reviewed by our team before they go live. The documents and links you sent us
      during setup have been deleted.
    </p>
    ${reasonNote(reason)}
    ${profileUrl ? `<div style="margin:22px 0;">${button(profileUrl, "View your profile")}</div>` : ""}
  `);
}

/** Sent to a tutor when an admin removes them from management without publishing (0088). */
export function managedTutorRemovedEmail({ name, reason, profileUrl }) {
  return wrap(`
    ${heading("We've stopped setting up your profile")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Hi ${escapeHtml(name || "there")}, the MatchTutor team will no longer be setting up your profile.
    </p>
    ${noteBox("Why:", reason)}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      Your profile is now yours to manage. It is still hidden, and everything on it has been kept, along
      with any documents and links you sent us. You can edit it, make it public and request verification
      yourself at any time.
    </p>
    ${profileUrl ? `<div style="margin:22px 0;">${button(profileUrl, "Go to your profile")}</div>` : ""}
  `);
}

/** Sent to the admins when a managed tutor presses "Send to the team" (0086). */
export function adminManagedDocumentsSentEmail({ tutorName, summary, answersRequest = false, note, reviewUrl }) {
  return wrap(`
    ${heading(answersRequest ? "A tutor sent the documents you asked for" : "A tutor sent us documents")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      <span style="font-weight:500;">${escapeHtml(tutorName || "A tutor")}</span>
      has added documents to their managed profile${summary ? ` (${escapeHtml(summary)})` : ""}.
    </p>
    ${noteBox("Their note:", note)}
    <div style="margin:22px 0;">${button(reviewUrl, "Open in the dashboard")}</div>
  `);
}

/** Sent to the admins when a managed tutor saves their note for the team (0081). */
export function adminManagedNoteEmail({ tutorName, note, reviewUrl }) {
  return wrap(`
    ${heading(note ? "A tutor left a note" : "A tutor cleared their note")}
    <p style="font-size:14px;line-height:1.55;color:${BODY};">
      <span style="font-weight:500;">${escapeHtml(tutorName || "A tutor")}</span>
      ${note ? "updated the note on their managed profile." : "removed the note on their managed profile."}
    </p>
    ${noteBox("Their note:", note)}
    <div style="margin:22px 0;">${button(reviewUrl, "Open in the dashboard")}</div>
  `);
}

// The admin's optional note on a decision (0074), HTML-escaped.
function reasonNote(reason) {
  return reason
    ? `<div style="font-size:14px;background:${PANEL};border:1px solid ${LINE};border-radius:10px;padding:14px 16px;margin:14px 0;white-space:pre-wrap;"><span style="font-weight:500;">Reviewer's note:</span> ${escapeHtml(reason)}</div>`
    : "";
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}
