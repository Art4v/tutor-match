import Link from "next/link";
import { Icon } from "@/components/Icon";
import {
  listManagedTutors,
  MANAGED_DOCS_FILTERS,
  MANAGED_PROFILE_FILTERS,
  MANAGED_SORTS,
  MANAGED_WAITING_FILTERS,
} from "@/lib/supabase/adminDashboard";
import { adminPaths } from "@/lib/admin/urls";
import { requireAdmin } from "../guard";
import { PageHeader, Panel, QueueList, QueueRow, Chip } from "../_components/ui";
import { formatDate } from "../_components/format";

export const metadata = { title: "Managed tutors" };

const FILTERS = [
  { name: "waiting", label: "Waiting for", any: "Waiting for anyone", options: MANAGED_WAITING_FILTERS },
  { name: "docs", label: "Documents", any: "Any documents status", options: MANAGED_DOCS_FILTERS },
  { name: "profile", label: "Profile", any: "Any profile status", options: MANAGED_PROFILE_FILTERS },
];

// Tutors in managed setup (0076, 0081, 0086): they joined through Quick join,
// an admin sets up their hidden profile and publishes it, which makes it
// verified and public and ends management. So everyone listed here is still
// being set up. The nav shows no count for them (by decision). Paged 50 at a
// time; the filters, sort and page live in the URL (?waiting=, ?docs=,
// ?profile=, ?sort=, ?page=) like /admin/users.
export default async function ManagedTutorsPage({ searchParams }) {
  const { admin } = await requireAdmin();
  const filters = Object.fromEntries(
    FILTERS.map((f) => {
      const value = (searchParams?.[f.name] ?? "").toString();
      return [f.name, f.options.some((o) => o.value === value) ? value : ""];
    })
  );
  const filtering = Object.values(filters).some(Boolean);
  const { tutors, total, page, pageSize, sort } = admin
    ? await listManagedTutors(admin, { ...filters, sort: (searchParams?.sort ?? "").toString(), page: searchParams?.page })
    : { tutors: [], total: 0, page: 1, pageSize: 50, sort: MANAGED_SORTS[0].value };
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const hrefFor = (p) => {
    const qs = new URLSearchParams();
    for (const [name, value] of Object.entries(filters)) if (value) qs.set(name, value);
    if (sort !== MANAGED_SORTS[0].value) qs.set("sort", sort);
    if (p > 1) qs.set("page", String(p));
    const q = qs.toString();
    return q ? `/admin/managed-tutors?${q}` : "/admin/managed-tutors";
  };
  const field = { height: 40, border: "1px solid var(--paper-line)", borderRadius: 10, outline: "none", background: "var(--paper-card)" };

  // "Unpublished changes": an admin has edited the profile. Nothing a managed
  // profile shows is live until Publish, so any edit is unpublished (this
  // replaced 0081's "Unsent changes", which compared edits with the last send).
  const row = (t) => {
    const chips = [
      t.docsState === "requested" ? (
        <Chip key="waiting" tone="muted">Waiting for tutor</Chip>
      ) : (
        <Chip key="waiting" tone="warn">Waiting for admin</Chip>
      ),
      t.adminEditedAt ? <Chip key="edit" tone="warn">Unpublished changes</Chip> : null,
      t.docsState === "requested" ? <Chip key="docs" tone="muted">Documents requested</Chip> : null,
      t.docsState === "sent" ? <Chip key="docs" tone="good">Documents sent</Chip> : null,
    ].filter(Boolean);
    return (
    <QueueRow
      href={adminPaths.managedTutor(t.id)}
      title={t.name}
      badge={<span className="inline-flex flex-wrap items-center gap-1.5">{chips}</span>}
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
        title={<span className="inline-flex items-center gap-2">{filtering ? "Matching tutors" : "Setting up"} {total > 0 && <Chip tone="warn">{total}</Chip>}</span>}
        lead="Hidden profiles waiting to be published. Open one to edit it, ask the tutor for documents, or publish it."
        padded={false}
      >
        {/* A plain GET form, so it works without JavaScript; a new filter or sort starts at page 1. */}
        <form className="py-4 grid grid-cols-1 sm:grid-cols-2 gap-2" action="/admin/managed-tutors">
          {FILTERS.map((f) => (
            <select key={f.name} name={f.name} defaultValue={filters[f.name]} aria-label={f.label} className="px-2.5 text-[14px] min-w-0" style={field}>
              <option value="">{f.any}</option>
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          ))}
          <select name="sort" defaultValue={sort} aria-label="Sort by" className="px-2.5 text-[14px] min-w-0" style={field}>
            {MANAGED_SORTS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <button
            type="submit"
            className="font-medium text-[14px] text-white sm:justify-self-start"
            style={{ background: "var(--accent)", borderRadius: 10, height: 40, padding: "0 16px" }}
          >
            Apply
          </button>
        </form>
        <QueueList items={tutors} empty={filtering ? "No tutors match." : "No tutors are being set up."} renderRow={row} />
        <div className="py-3 flex items-center justify-between text-[13px] text-slate-500" style={{ borderTop: "1px solid var(--paper-line)" }}>
          <span>
            {total} {total === 1 ? "tutor" : "tutors"}
          </span>
          {pages > 1 && (
            <span className="inline-flex items-center gap-3">
              {page > 1 && (
                <Link href={hrefFor(page - 1)} className="inline-flex items-center gap-1" style={{ color: "var(--accent)" }}>
                  <Icon name="chevron-left" size={14} /> Previous
                </Link>
              )}
              <span>
                Page {page} of {pages}
              </span>
              {page < pages && (
                <Link href={hrefFor(page + 1)} className="inline-flex items-center gap-1" style={{ color: "var(--accent)" }}>
                  Next <Icon name="chevron-right" size={14} />
                </Link>
              )}
            </span>
          )}
        </div>
      </Panel>
    </>
  );
}
