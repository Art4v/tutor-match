import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Icon } from "@/components/Icon";
import { getManagedTutorForAdmin, listHistory } from "@/lib/supabase/adminDashboard";
import { adminPaths } from "@/lib/admin/urls";
import { requireAdmin } from "../../guard";
import { PageHeader, Panel, Inset, Chip, HistoryList } from "../../_components/ui";
import { DecisionPanel } from "../../_components/DecisionPanel";
import { RetryPurgeButton } from "../../_components/RetryPurgeButton";
import { SupportingDocumentsList } from "../../_components/SupportingDocumentsList";
import { formatDate, formatDateTime } from "../../_components/format";
import { getVerificationDocsForAdmin } from "@/lib/admin/verificationDocs";

export const metadata = { title: "Managed tutor" };

// One tutor in managed setup (0076, 0081, 0086, 0088): their private files and
// links and their note, the editor link, and three panels:
//   Publish            verified, or verified with the marks verified seal; makes
//                      the profile public and ends management in one step.
//   Request documents  tells the tutor what else to add (never blocks Publish).
//   Remove from management  ends setup without publishing (reason required,
//                      behind a confirm dialog); same end state as an opt-out.
// A tutor who is no longer managed (published, removed or opted out) is redirected to
// their account page, which is also where the refresh after Publish and old
// History links land.
export default async function ManagedTutorPage({ params }) {
  const { supabase, admin } = await requireAdmin();
  if (!admin) notFound();

  const tutor = await getManagedTutorForAdmin(admin, params.id);
  if (!tutor) {
    const { data: account } = await admin.from("profiles").select("id").eq("id", params.id).maybeSingle();
    if (account) redirect(adminPaths.user(params.id));
    notFound();
  }
  const history = await listHistory(supabase, { targetType: "tutor", targetId: tutor.id, pageSize: 20 });
  const { docs, links, purgePending } = await getVerificationDocsForAdmin(admin, tutor.id);
  const { setup } = tutor;

  return (
    <>
      <PageHeader icon="user" title={tutor.name} lead="In managed setup" back={{ href: adminPaths.managedTutors(), label: "Managed tutors" }} />

      <div className="space-y-5">
        <Panel>
          <div className="pt-5">
            <Inset>
              <div className="flex flex-wrap gap-1.5 mb-2">
                <Chip tone="warn">Setting up</Chip>
                <Chip tone="muted">Hidden</Chip>
                {setup.docsState === "requested" && <Chip tone="muted">Documents requested</Chip>}
                {setup.docsState === "sent" && <Chip tone="good">Documents sent</Chip>}
                {!tutor.emailConfirmed && <Chip tone="warn">Email not confirmed</Chip>}
                {tutor.accountStatus === "disabled" && <Chip tone="bad">Disabled</Chip>}
              </div>
              <dl className="grid grid-cols-[130px_1fr] gap-y-1 text-[13.5px]">
                <dt className="text-slate-500">Email</dt>
                <dd className="text-slate-800 break-all">{tutor.email || "Unknown"}</dd>
                <dt className="text-slate-500">Managed since</dt>
                <dd className="text-slate-800">{formatDateTime(tutor.managedAt)}</dd>
                <dt className="text-slate-500">Last admin edit</dt>
                <dd className="text-slate-800">{tutor.adminEditedAt ? formatDateTime(tutor.adminEditedAt) : "None yet"}</dd>
              </dl>
              {!tutor.emailConfirmed && (
                <p className="text-[12.5px] text-slate-500 mt-2">
                  They need to confirm their email before you can publish them, since unconfirmed accounts never appear publicly.
                </p>
              )}
              <div className="flex flex-wrap gap-x-5 gap-y-1 mt-3 text-[13px]">
                <Link href={adminPaths.managedTutorEdit(tutor.id)} className="inline-flex items-center gap-1.5 font-medium" style={{ color: "var(--accent)" }}>
                  <Icon name="pencil" size={13} /> Edit profile
                </Link>
                <Link href={adminPaths.user(tutor.id)} className="inline-flex items-center gap-1.5" style={{ color: "var(--accent)" }}>
                  Account
                </Link>
              </div>
            </Inset>
          </div>
        </Panel>

        <Panel
          title="Documents and links"
          lead={
            setup.docsSentAt
              ? `Private to admins. The tutor last pressed Send to the team on ${formatDateTime(setup.docsSentAt)}. Deleted automatically when you publish.`
              : `Private to admins. The tutor can add more at any time before you publish${tutor.materialsSubmittedAt ? "" : ", and hasn't finished the Quick join documents step yet"}. Deleted automatically when you publish.`
          }
        >
          <SupportingDocumentsList docs={docs} links={links} />
        </Panel>

        {purgePending > 0 && <RetryPurgeButton tutorId={tutor.id} count={purgePending} />}

        <Panel
          title="Tutor's note"
          lead={
            setup.tutorNote
              ? `Private to admins. Last changed ${formatDateTime(setup.tutorNoteUpdatedAt)}. The tutor can rewrite it at any time.`
              : "The tutor can leave one note for the team at any time before you publish."
          }
        >
          {setup.tutorNote ? (
            <p className="text-[13.5px] text-slate-700 whitespace-pre-wrap break-words">{setup.tutorNote}</p>
          ) : (
            <p className="text-[13.5px] text-slate-500">No note yet.</p>
          )}
        </Panel>

        {setup.changeNote && (
          <Panel title="Earlier change request" lead="Sent by the tutor under the previous review flow, before profiles were published directly.">
            <p className="text-[13.5px] text-slate-700 whitespace-pre-wrap break-words">{setup.changeNote}</p>
          </Panel>
        )}

        {tutor.isAdmin ? null : (
          <>
            <Panel
              title="Request documents"
              lead={
                setup.docsState === "requested"
                  ? `You asked on ${formatDate(setup.docsRequestedAt)}: "${setup.docsRequestMessage}". The tutor hasn't sent anything since. A new request replaces it.`
                  : "Ask the tutor for more documentation. They are notified and emailed with your message, and can add files or links from their profile. This doesn't stop you publishing."
              }
            >
              <DecisionPanel
                key={`docs-${setup.docsRequestedAt ?? "none"}`}
                endpoint="/api/admin/managed-tutors"
                body={{ tutorId: tutor.id }}
                reasonLabel="Message to the tutor"
                reasonHint="Required. Shown in their email and on their profile."
                actions={[
                  {
                    key: "request",
                    path: "request-documents",
                    label: setup.docsState === "requested" ? "Send a new request" : "Request documents",
                    busyLabel: "Sending…",
                    tone: "neutral",
                    icon: "file-text",
                    body: {},
                    requireReason: true,
                    doneText: "Request sent to the tutor.",
                  },
                ]}
              />
            </Panel>

            <Panel
              title="Publish"
              lead="Makes the profile verified and public in one step, and hands it to the tutor. From then on their changes go through the usual profile review. Choose the badge: the marks verified seal says we can fully support their marks."
            >
              {!tutor.emailConfirmed ? (
                <p className="text-[13.5px] text-slate-500">This tutor can&apos;t be published until they confirm their email.</p>
              ) : (
                <DecisionPanel
                  endpoint="/api/admin/managed-tutors"
                  body={{ tutorId: tutor.id }}
                  reasonLabel="Note to the tutor (optional)"
                  reasonHint="Included in their email."
                  actions={[
                    {
                      key: "publish",
                      path: "publish",
                      label: "Publish (verified)",
                      busyLabel: "Publishing…",
                      tone: "primary",
                      icon: "shield-check",
                      body: { marks: false },
                      doneText: "Published with the verified badge. Management has ended.",
                    },
                    {
                      key: "publish-marks",
                      path: "publish",
                      label: "Publish with marks seal",
                      busyLabel: "Publishing…",
                      tone: "primary",
                      icon: "shield-check",
                      body: { marks: true },
                      doneText: "Published with the marks verified seal. Management has ended.",
                    },
                  ]}
                />
              )}
            </Panel>

            <Panel
              title="Remove from management"
              lead="Stop setting up this profile without publishing it. The tutor becomes an ordinary unverified tutor: their profile stays hidden, everything on it and their private files and links are kept, and they can manage it themselves. They are notified and emailed your reason. They can opt in again through Quick join."
            >
              <DecisionPanel
                endpoint="/api/admin/managed-tutors"
                body={{ tutorId: tutor.id }}
                reasonLabel="Reason for the tutor"
                reasonHint="Required. Included in their email."
                actions={[
                  {
                    key: "remove",
                    path: "remove",
                    label: "Remove from management",
                    busyLabel: "Removing…",
                    tone: "danger-outline",
                    icon: "ban",
                    body: {},
                    requireReason: true,
                    confirm: {
                      title: `Remove ${tutor.name || "this tutor"} from management?`,
                      body: "Their profile stays hidden and becomes theirs to manage. This can't be undone from the dashboard; they would have to opt in again through Quick join.",
                      confirmLabel: "Remove",
                    },
                    doneText: "Removed from management. The tutor has been emailed.",
                  },
                ]}
              />
            </Panel>
          </>
        )}

        <Panel title="History" padded={false}>
          <HistoryList rows={history.rows} empty="No admin actions on this tutor yet." />
        </Panel>
      </div>
    </>
  );
}
