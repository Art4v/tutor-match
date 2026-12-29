// Server-side date formatting for /admin, pinned to Sydney so the server and
// client never disagree at hydration (see ReviewItem.jsx).
const dateFmt = new Intl.DateTimeFormat("en-AU", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Australia/Sydney",
});
const dateTimeFmt = new Intl.DateTimeFormat("en-AU", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Australia/Sydney",
});

export const formatDate = (iso) => (iso ? dateFmt.format(new Date(iso)) : "");
export const formatDateTime = (iso) => (iso ? dateTimeFmt.format(new Date(iso)) : "");

// History action -> plain words. Keep in step with the admin_actions CHECK (0074, 0076, 0081, 0083, 0084, 0086, 0088, 0094).
export const ACTION_LABELS = {
  verification_approved: "Approved verification",
  verification_rejected: "Rejected verification",
  verification_removed: "Removed verification",
  review_approved: "Published review",
  review_rejected: "Rejected review",
  report_disable_reported: "Disabled reported account",
  report_disable_reporter: "Disabled reporter",
  report_dismiss: "Dismissed report",
  report_remove_review: "Removed reported review",
  revision_approved: "Approved profile changes",
  revision_rejected: "Rejected profile changes",
  account_disabled: "Disabled account",
  account_enabled: "Re-enabled account",
  author_granted: "Granted authoring",
  author_revoked: "Revoked authoring",
  company_invited: "Invited centre",
  company_link_issued: "Copied claim link",
  company_hidden: "Hid centre",
  company_shown: "Made centre live",
  company_deleted: "Deleted centre",
  tutor_invite_rotated: "Rotated tutor invite link",
  managed_profile_edited: "Edited managed profile",
  managed_avatar_imported: "Imported avatar from URL",
  managed_visibility_set: "Changed managed profile visibility",
  managed_document_changed: "Changed managed profile documents",
  verification_set: "Set verification",
  managed_setup_done: "Marked profile set up",
  managed_setup_sent: "Sent profile to tutor for approval",
  managed_setup_resent: "Resent approval email",
  managed_setup_recalled: "Recalled profile from tutor",
  managed_tutor_verified: "Verified tutor and ended setup",
  managed_tutor_published: "Published managed tutor",
  managed_documents_requested: "Requested documents from tutor",
  managed_tutor_removed: "Removed tutor from management",
  marks_granted: "Granted marks verified seal",
  marks_declined: "Declined marks verification",
  marks_revoked: "Removed marks verified seal",
};

// The History filter groups actions by prefix (lib/supabase/adminDashboard.js).
export const ACTION_GROUPS = [
  { value: "verification", label: "Verification" },
  { value: "marks", label: "Marks seal" },
  { value: "review", label: "Reviews" },
  { value: "report", label: "Reports" },
  { value: "revision", label: "Profile changes" },
  { value: "account", label: "Account status" },
  { value: "author", label: "Authoring" },
  { value: "company", label: "Tutoring centres" },
  { value: "managed", label: "Managed tutors" },
  { value: "tutor_invite", label: "Invite link" },
];

// Keep in sync with the 0059 CHECK + ReportModal + lib/email/send.js.
export const REPORT_CATEGORY_LABELS = {
  harassment: "Harassment or abuse",
  spam: "Spam",
  inappropriate: "Inappropriate content",
  scam: "Scam or fraud",
  other: "Other",
  inappropriate_review: "Inappropriate review",
};
