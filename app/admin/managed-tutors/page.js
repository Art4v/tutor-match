import { listManagedTutors } from "@/lib/supabase/adminDashboard";
import { adminPaths } from "@/lib/admin/urls";
import { requireAdmin } from "../guard";
import { PageHeader, Panel, QueueList, QueueRow, Chip } from "../_components/ui";
import { formatDate } from "../_components/format";

export const metadata = { title: "Managed tutors" };

// Tutors in managed setup (0076, 0081, 0086): they joined through Quick join,
// an admin sets up their hidden profile and publishes it, which makes it
// verified and public and ends management. So everyone listed here is still
// being set up; the nav badge counts them all.
export default async function ManagedTutorsPage() {
  const { admin } = await requireAdmin();
  const tutors = admin ? await listManagedTutors(admin) : [];

  // "Unpublished changes": an admin has edited the profile. Nothing a managed
  // profile shows is live until Publish, so any edit is unpublished (this
  // replaced 0081's "Unsent changes", which compared edits with the last send).
  const row = (t) => {
    const chips = [
      t.adminEditedAt ? <Chip key="edit" tone="warn">Unpublished changes</Chip> : null,
      t.docsState === "requested" ? <Chip key="docs" tone="muted">Documents requested</Chip> : null,
      t.docsState === "sent" ? <Chip key="docs" tone="good">Documents sent</Chip> : null,
    ].filter(Boolean);
    return (
    <QueueRow
      href={adminPaths.managedTutor(t.id)}
      title={t.name}
      badge={chips.length ? <span className="inline-flex flex-wrap items-center gap-1.5">{chips}</span> : null}
      meta={[
        t.materialsSubmitted ? "Documents step done" : "Documents step not done",
        t.hasNote ? "Left a note" : null,
        t.adminEditedAt ? `Last edited ${formatDate(t.adminEditedAt)}` : "Not edited yet",
      ]
        .filter(Boolean)
        .join(" · ")}
      aside={t.docsState === "sent" && t.docsSentAt ? `Sent ${formatDate(t.docsSentAt)}` : `Joined ${formatDate(t.managedAt)}`}
    />
    );
  };

  return (
    <>
      <PageHeader
        icon="send"
        title="Managed tutors"
        lead="Tutors who joined through Quick join. Set up their profile, then publish it. Publishing verifies them (with the marks verified seal if you choose), makes the profile public and hands it to the tutor."
      />
      <Panel
        title={<span className="inline-flex items-center gap-2">Setting up {tutors.length > 0 && <Chip tone="warn">{tutors.length}</Chip>}</span>}
        lead="Hidden profiles waiting to be published. Open one to edit it, ask the tutor for documents, or publish it."
        padded={false}
      >
        <QueueList items={tutors} empty="No tutors are being set up." renderRow={row} />
      </Panel>
    </>
  );
}
