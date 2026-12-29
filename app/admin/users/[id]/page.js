import { notFound } from "next/navigation";
import { Icon } from "@/components/Icon";
import { getUserForAdmin, listHistory } from "@/lib/supabase/adminDashboard";
import { requireAdmin } from "../../guard";
import { PageHeader, Panel, Inset, Chip, HistoryList } from "../../_components/ui";
import { DecisionPanel } from "../../_components/DecisionPanel";
import { formatDate, formatDateTime } from "../../_components/format";
import { RetryPurgeButton } from "../../_components/RetryPurgeButton";
import { getVerificationDocsForAdmin } from "@/lib/admin/verificationDocs";
import { adminPaths } from "@/lib/admin/urls";

export const metadata = { title: "Account" };

const SEAL_LABELS = { none: "none", pending: "requested", verified: "held", declined: "declined" };
const ROLE_LABELS = { tutor: "Tutor", student: "Student", partner: "Centre owner" };

// One account: who they are, verification, enable / disable, blog authoring, and
// every admin action taken on them. For admins (and you) only verification can
// be changed here, by decision, since the admins are tutors: is_admin and an
// admin's status change only in SQL (supabase/utilities/grant_admin.sql).
export default async function UserDetailPage({ params }) {
  const { supabase, user: me, admin } = await requireAdmin();
  if (!admin) notFound();

  const user = await getUserForAdmin(admin, params.id);
  if (!user) notFound();

  const history = await listHistory(supabase, { targetId: user.id, pageSize: 20 });
  const locked = user.is_admin || user.id === me.id;
  const isTutor = !!user.tutor && !user.tutor.partner_id;
  const name = user.full_name || "This account";
  const disabled = user.status === "disabled";
  // The marks verified seal (0083): only a verified tutor who is not a
  // centre's tutor can hold it.
  const canHoldSeal = isTutor && user.tutor.verification_status === "verified";
  const hasSeal = canHoldSeal && user.tutor.marks_status === "verified";
  // Private files that verifying should have deleted (0079).
  const purgePending = canHoldSeal ? (await getVerificationDocsForAdmin(admin, user.id)).purgePending : 0;

  return (
    <>
      <PageHeader icon="user" title={name} lead={ROLE_LABELS[user.role] || "No role chosen yet"} back={{ href: "/admin/users", label: "Users" }} />

      <div className="space-y-5">
        <Panel>
          <div className="pt-5">
            <Inset>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {user.is_admin && <Chip tone="good">Admin</Chip>}
                {user.can_author_articles && <Chip>Author</Chip>}
                <Chip tone={disabled ? "bad" : "good"}>{disabled ? "Disabled" : "Enabled"}</Chip>
                {user.tutor && <Chip>Verification: {user.tutor.verification_status}</Chip>}
                {canHoldSeal && <Chip tone={hasSeal ? "good" : undefined}>Marks seal: {SEAL_LABELS[user.tutor.marks_status] || "none"}</Chip>}
                {user.tutor?.managed_at && <Chip tone="good">Managed</Chip>}
              </div>
              <dl className="grid grid-cols-[110px_1fr] gap-y-1 text-[13.5px]">
                <dt className="text-slate-500">Email</dt>
                <dd className="text-slate-800 break-all">{user.email || "Unknown"}</dd>
                <dt className="text-slate-500">Joined</dt>
                <dd className="text-slate-800">{formatDate(user.created_at)}</dd>
                <dt className="text-slate-500">Last sign-in</dt>
                <dd className="text-slate-800">{user.lastSignInAt ? formatDateTime(user.lastSignInAt) : "Never"}</dd>
              </dl>
              <div className="flex flex-wrap gap-x-5 gap-y-1 mt-3 text-[13px]">
                {user.tutor?.slug && (
                  <a href={`/tutor/${user.tutor.slug}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5" style={{ color: "var(--accent)" }}>
                    Tutor profile <Icon name="external" size={13} />
                  </a>
                )}
                {user.tutor?.managed_at && (
                  <a href={adminPaths.managedTutor(user.id)} className="inline-flex items-center gap-1.5" style={{ color: "var(--accent)" }}>
                    Manage profile
                  </a>
                )}
                {user.company?.slug && (
                  <a href={`/centres/${user.company.slug}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5" style={{ color: "var(--accent)" }}>
                    {user.company.name} <Icon name="external" size={13} />
                  </a>
                )}
              </div>
            </Inset>
          </div>
        </Panel>

        {isTutor && (
          <VerificationPanel tutorId={user.id} name={name} tutor={user.tutor} purgePending={purgePending} />
        )}

        {locked ? (
          <Panel>
            <p className="pt-5 text-[13.5px] text-slate-500">
              {user.id === me.id
                ? "This is your own account, so its status and blog authoring can't be changed here."
                : "An admin's account status and blog authoring can't be changed here. Admin access itself changes only in SQL, with supabase/utilities/grant_admin.sql."}
            </p>
          </Panel>
        ) : (
          <>
            <Panel title="Account status" lead={disabled ? "Disabled accounts are parked on the disabled screen and hidden from search, with every review they wrote." : "Disabling parks this user on the disabled screen and hides them from search, with every review they wrote. Nobody is emailed."}>
              <DecisionPanel
                endpoint="/api/admin/users/status"
                body={{ userId: user.id }}
                reasonHint="For History only."
                actions={[
                  disabled
                    ? { key: "enable", label: "Re-enable account", busyLabel: "Saving…", tone: "primary", icon: "check", body: { status: "enabled" }, doneText: `${name} is enabled again.` }
                    : { key: "disable", label: "Disable account", busyLabel: "Disabling…", tone: "danger", icon: "ban", body: { status: "disabled" }, doneText: `${name} was disabled.` },
                ]}
              />
            </Panel>

            {isTutor && (
              <Panel title="Blog authoring" lead={user.can_author_articles ? "This tutor can write and publish articles at /author." : "Lets this tutor write and publish articles at /author. Revoking freezes their articles rather than unpublishing them."}>
                <DecisionPanel
                  endpoint="/api/admin/users/author"
                  body={{ userId: user.id }}
                  reasonHint="For History only."
                  actions={[
                    user.can_author_articles
                      ? { key: "revoke", label: "Revoke authoring", busyLabel: "Saving…", tone: "danger-outline", icon: "x", body: { enabled: false }, doneText: "Authoring revoked." }
                      : { key: "grant", label: "Grant authoring", busyLabel: "Saving…", tone: "primary", icon: "pencil", body: { enabled: true }, doneText: "Authoring granted." },
                  ]}
                />
              </Panel>
            )}
          </>
        )}

        <Panel title="History" padded={false}>
          <HistoryList rows={history.rows} empty="No admin actions on this account yet." />
        </Panel>
      </div>
    </>
  );
}

// Moves a tutor between unverified, verified (the tick) and the marks verified
// seal. Gaining or losing verification is /api/admin/verification/set (0094);
// changing only the seal is /api/admin/marks/set (0083). One DecisionPanel
// covers both, so they share a note. An open verification request is decided on
// its own page, where its documents are.
function VerificationPanel({ tutorId, name, tutor, purgePending }) {
  const verified = tutor.verification_status === "verified";
  const hasSeal = verified && tutor.marks_status === "verified";
  const link = { color: "var(--accent)" };

  const blocked = tutor.managed_at ? (
    <>
      MatchTutor is setting this profile up, so they are verified when it is published.{" "}
      <a href={adminPaths.managedTutor(tutorId)} style={link}>Go to managed setup</a>
    </>
  ) : tutor.verification_status === "pending" ? (
    <>
      This tutor has an open verification request.{" "}
      <a href={adminPaths.verification(tutorId)} style={link}>Review the request</a>
    </>
  ) : !verified && !tutor.email_confirmed_at ? (
    "This tutor hasn't confirmed their email yet, so they can't be verified."
  ) : null;

  const removeVerification = {
    key: "remove",
    path: "verification/set",
    label: "Remove verification",
    busyLabel: "Removing…",
    tone: "danger-outline",
    icon: "x",
    body: { level: "none" },
    doneText: `${name} is no longer verified.`,
    confirm: {
      title: "Remove verification?",
      body: `${name} will lose ${hasSeal ? "the marks verified seal and their verification" : "their verified badge"} and leave browse and search. Their profile link keeps working, and they can request verification again. Any profile changes waiting for approval are discarded.`,
    },
  };
  const actions = hasSeal
    ? [
        { key: "revoke", path: "marks/set", label: "Remove seal (keep tick)", busyLabel: "Saving…", tone: "neutral", icon: "check", body: { granted: false }, doneText: "Marks verified seal removed. They are still verified." },
        removeVerification,
      ]
    : verified
      ? [
          { key: "grant", path: "marks/set", label: "Grant seal", busyLabel: "Saving…", tone: "primary", icon: "shield-check", body: { granted: true }, doneText: `${name} now holds the marks verified seal.` },
          removeVerification,
        ]
      : [
          { key: "verify", path: "verification/set", label: "Verify (tick)", busyLabel: "Verifying…", tone: "neutral", icon: "check", body: { level: "verified" }, doneText: `${name} is now verified.` },
          { key: "verify_marks", path: "verification/set", label: "Verify with marks seal", busyLabel: "Verifying…", tone: "primary", icon: "shield-check", body: { level: "marks" }, doneText: `${name} is now verified, with the marks verified seal.` },
        ];

  const lead = hasSeal
    ? "This tutor shows the marks verified seal in place of their verified badge and ranks at the top of search."
    : verified
      ? "This tutor shows the verified badge. Grant the seal only when you can fully support the marks on their profile: it replaces the badge and ranks them at the top of search."
      : "This tutor isn't verified, so they don't appear in browse or search. Add the marks seal only when you can fully support the marks on their profile.";

  return (
    <Panel title="Verification" lead={lead}>
      {purgePending > 0 && (
        <div className="mb-4">
          <RetryPurgeButton tutorId={tutorId} count={purgePending} />
        </div>
      )}
      {verified && tutor.marks_status === "pending" && (
        <p className="text-[13px] text-slate-500 mb-3">
          This tutor has asked for the marks verified seal.{" "}
          <a href={adminPaths.verification(tutorId)} style={link}>Review the request</a>
        </p>
      )}
      {!blocked && tutor.visibility !== "public" && (
        <p className="text-[13px] text-slate-500 mb-3">
          Their profile isn&apos;t public, so it stays out of browse and search until they change that, verified or not.
        </p>
      )}
      {blocked ? (
        <p className="text-[13.5px] text-slate-500">{blocked}</p>
      ) : (
        <DecisionPanel endpoint="/api/admin" body={{ tutorId }} reasonHint="Emailed to the tutor with the change." actions={actions} />
      )}
    </Panel>
  );
}
