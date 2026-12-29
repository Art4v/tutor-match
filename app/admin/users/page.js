import Link from "next/link";
import { Icon } from "@/components/Icon";
import { searchUsers, USER_BADGE_FILTERS } from "@/lib/supabase/adminDashboard";
import { adminPaths } from "@/lib/admin/urls";
import { requireAdmin } from "../guard";
import { PageHeader, Panel, QueueList, QueueRow, Chip } from "../_components/ui";
import { formatDate } from "../_components/format";

export const metadata = { title: "Users" };

// Search by name, or by exact email, optionally narrowed to a badge. A plain
// GET form, so the query and page live in the URL like /browse's filters.
export default async function UsersPage({ searchParams }) {
  const { admin } = await requireAdmin();
  const q = (searchParams?.q ?? "").toString().slice(0, 200);
  const badgeParam = (searchParams?.badge ?? "").toString();
  const badge = USER_BADGE_FILTERS.some((f) => f.value === badgeParam) ? badgeParam : "";
  const { users, total, page, pageSize } = admin
    ? await searchUsers(admin, { q, badge, page: searchParams?.page })
    : { users: [], total: 0, page: 1, pageSize: 50 };
  const pages = Math.max(1, Math.ceil(total / pageSize));

  const hrefFor = (p) => {
    const qs = new URLSearchParams();
    if (q) qs.set("q", q);
    if (badge) qs.set("badge", badge);
    if (p > 1) qs.set("page", String(p));
    const s = qs.toString();
    return s ? `/admin/users?${s}` : "/admin/users";
  };
  const field = { height: 40, border: "1px solid var(--paper-line)", borderRadius: 10, outline: "none", background: "var(--paper-card)" };
  const filtering = Boolean(q || badge);

  return (
    <>
      <PageHeader icon="users" title="Users" lead="Find an account to verify a tutor or remove their verification, disable or re-enable it, or change blog authoring." />
      <Panel padded={false}>
        <form className="py-4 flex flex-col sm:flex-row gap-2" action="/admin/users">
          <input
            name="q"
            defaultValue={q}
            placeholder="Name or exact email"
            aria-label="Search users"
            className="flex-1 min-w-0 px-3 text-[14px]"
            style={field}
          />
          <select name="badge" defaultValue={badge} aria-label="Filter by badge" className="px-2.5 text-[14px] sm:w-[210px]" style={field}>
            <option value="">Any badge</option>
            {USER_BADGE_FILTERS.map((f) => (
              <option key={f.value} value={f.value}>{f.label}</option>
            ))}
          </select>
          <button
            type="submit"
            className="font-medium text-[14px] text-white shrink-0"
            style={{ background: "var(--accent)", borderRadius: 10, height: 40, padding: "0 16px" }}
          >
            Search
          </button>
        </form>
        <QueueList
          items={users}
          empty={filtering ? "No accounts match." : "No accounts yet."}
          renderRow={(u) => (
            <QueueRow
              href={adminPaths.user(u.id)}
              title={u.full_name || "No name"}
              meta={`${u.role ? u.role[0].toUpperCase() + u.role.slice(1) : "No role yet"} · joined ${formatDate(u.created_at)}`}
              aside={
                <span className="inline-flex flex-wrap justify-end gap-1.5">
                  {u.tutor?.marks_status === "verified" ? (
                    <Chip tone="good">Marks verified</Chip>
                  ) : (
                    u.tutor?.verification_status === "verified" && <Chip tone="good">Verified</Chip>
                  )}
                  {u.tutor?.marks_status === "pending" && <Chip tone="warn">Seal requested</Chip>}
                  {u.is_admin && <Chip tone="good">Admin</Chip>}
                  {u.can_author_articles && <Chip>Author</Chip>}
                  {u.status === "disabled" && <Chip tone="bad">Disabled</Chip>}
                </span>
              }
            />
          )}
        />

        <div className="py-3 flex items-center justify-between text-[13px] text-slate-500" style={{ borderTop: "1px solid var(--paper-line)" }}>
          <span>
            {total} {total === 1 ? "account" : "accounts"}
          </span>
          {pages > 1 && (
            <span className="inline-flex items-center gap-3">
              {page > 1 && (
                <Link href={hrefFor(page - 1)} className="inline-flex items-center gap-1" style={{ color: "var(--accent)" }}>
                  <Icon name="chevron-left" size={14} /> Newer
                </Link>
              )}
              <span>
                Page {page} of {pages}
              </span>
              {page < pages && (
                <Link href={hrefFor(page + 1)} className="inline-flex items-center gap-1" style={{ color: "var(--accent)" }}>
                  Older <Icon name="chevron-right" size={14} />
                </Link>
              )}
            </span>
          )}
        </div>
      </Panel>
    </>
  );
}
