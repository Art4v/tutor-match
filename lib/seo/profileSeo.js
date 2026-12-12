// ============================================================================
// Search-facing text for a tutor profile (/tutor/[slug]).
// ----------------------------------------------------------------------------
// Profiles rank on their own (no suburb or school landing pages), so the title
// carries the words a search like "english advanced tutor parramatta" uses:
// name, the tutor's FIRST subject (their own drag order, so they choose what
// leads) and base suburb. A title fits about 60 characters before Google cuts
// it, which is why it names one subject; the rest are in the description and
// on the page. Pure, shared by generateMetadata and the profile header.
// ============================================================================

import { subjectLabel } from "@/lib/subjects";

/** "Jane Smith · HSC English Advanced Tutor in Parramatta | MatchTutor" */
export function profileTitle(tutor) {
  const subject = tutor.subjects?.[0] ? subjectLabel(tutor.subjects[0]) : "";
  const role = subject ? `${subject} Tutor` : "Tutor";
  const onlineOnly = !tutor.deliversInPerson && tutor.deliversOnline;
  const what = onlineOnly
    ? `Online ${role}`
    : tutor.suburb
      ? `${role} in ${tutor.suburb}`
      : role;
  return `${tutor.name} · ${what} | MatchTutor`;
}

/**
 * The tutor's high school, for "<School> graduate" in the header and the meta
 * description: the first high-school education entry with a name, as typed.
 * Null when there is none.
 */
export function graduateSchool(tutor) {
  const row = (tutor.education ?? []).find(
    (e) => (e.level ?? "high_school") === "high_school" && e.school?.trim(),
  );
  return row ? row.school.trim() : null;
}
