// SERVER-ONLY. What the /api/admin/verification routes do after their RPC
// applied: storage clean-up plus the tutor's notification and email. An
// approved request (0074) and a direct change from /admin/users/[id] (0094)
// end in the same state, so the tutor hears about them the same way.

import { notifyUser } from "@/lib/notifications";
import { userApprovedEmail, userApprovedWithMarksEmail, userVerificationRemovedEmail } from "@/lib/email/send";
import { purgeVerificationDocs } from "@/lib/admin/verificationDocs";
import { removeStagedFiles } from "@/lib/supabase/storage";

const noteText = (reason) => (reason ? ` Reviewer's note: "${reason}".` : "");

/** `result` is the RPC's return ({ name, slug, marks, reason }). Returns { purgeFailed }. */
export async function afterVerified(admin, { tutorId, result, origin }) {
  const withMarks = result?.marks === true;
  const name = result?.name || "";
  const reason = result?.reason || null;
  const profileUrl = result?.slug ? `${origin}/tutor/${result.slug}` : null;

  // Verifying flagged the tutor's private files (0079). If this fails the
  // approval stands, and the admin pages offer a Retry.
  const purgeFailed = !(await purgeVerificationDocs(admin, tutorId)).ok;

  const main = withMarks
    ? "Your profile is now verified and shows the marks verified seal, and ranks at the top of search."
    : "Your profile now shows the verified badge and ranks higher in search.";
  await notifyUser(admin, tutorId, {
    type: "verification_approved",
    title: withMarks ? "You're verified, marks included ✓" : "You're verified ✓",
    body: `${main}${noteText(reason)}`,
    email: {
      subject: withMarks ? "You're verified on MatchTutor, marks included ✓" : "You're verified on MatchTutor ✓",
      html: withMarks
        ? userApprovedWithMarksEmail({ name, reason, profileUrl })
        : userApprovedEmail({ name, reason, profileUrl }),
    },
  });

  return { purgeFailed };
}

/** `result.staged` holds the files of the profile draft the removal cancelled. */
export async function afterVerificationRemoved(admin, { tutorId, result, origin }) {
  const reason = result?.reason || null;
  if (admin) {
    try {
      await removeStagedFiles(admin, Array.isArray(result?.staged) ? result.staged : []);
    } catch (err) {
      console.error("[admin] staged file clean-up failed:", err);
    }
  }
  await notifyUser(admin, tutorId, {
    type: "verification_removed",
    title: "Verification removed",
    body: `An admin removed the verification from your profile, so it no longer appears in search. You can request verification again.${noteText(reason)}`,
    email: {
      subject: "Your MatchTutor verification was removed",
      html: userVerificationRemovedEmail({ name: result?.name, reason, profileUrl: `${origin}/profile` }),
    },
  });
}
