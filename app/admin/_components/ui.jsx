import Link from "next/link";
import { Icon } from "@/components/Icon";
import { ACTION_LABELS, formatDateTime } from "./format";
import { historyTargetHref } from "@/lib/admin/urls";

// Presentational building blocks shared by every /admin page. Server-safe (no
// hooks); the interactive pieces live in DecisionPanel.jsx.
//
// Rows, not cards: a Panel is a SECTION (heading, content, bottom rule) with no
// box, and queues are ruled rows flush with the heading. The only boxes left
// are Inset (the item under review) and DecidedNote, with 4px corners.

// `icon` is accepted for call-site compatibility and ignored: no icons beside
// headings.
// eslint-disable-next-line no-unused-vars
export function PageHeader({ icon, title, lead, back }) {
  return (
    <div className="mb-5">
      {back && (
        <Link href={back.href} className="inline-flex items-center gap-1 text-[13px] mb-3" style={{ color: "var(--accent)" }}>
          <Icon name="chevron-left" size={14} /> {back.label}
        </Link>
      )}
      <div className="flex items-start gap-3">
        <div className="min-w-0">
          <h1 className="text-[30px] leading-tight" style={{ color: "var(--ink-graphite)", fontWeight: 300, letterSpacing: "-0.025em" }}>
            {title}
          </h1>
          {lead && <p className="text-[13.5px] text-slate-500 mt-1">{lead}</p>}
        </div>
      </div>
    </div>
  );
}

export function Panel({ title, lead, children, className = "", padded = true }) {
  return (
    <section className={`border-b border-[color:var(--paper-line)] py-6 ${className}`}>
      {(title || lead) && (
        <div className="pb-3">
          {title && <h2 className="text-[20px] font-light text-slate-800 tracking-tight">{title}</h2>}
          {lead && <p className="text-[14px] text-slate-500 mt-1">{lead}</p>}
        </div>
      )}
      {/* `padded` is kept for call sites; a section has no inner padding. */}
      <div className={padded ? "" : ""}>{children}</div>
    </section>
  );
}

/** A soft inset box for the item under review (a profile, a review body). */
export function Inset({ children, className = "" }) {
  return (
    <div className={`text-[14px] ${className}`} style={{ background: "var(--bg-soft)", border: "1px solid var(--paper-line)", borderRadius: 4, padding: 16 }}>
      {children}
    </div>
  );
}

export function EmptyState({ children }) {
  return <p className="py-4 text-[14px] text-slate-500">{children}</p>;
}

/** A queue: a list of linked rows. */
export function QueueList({ items, empty, renderRow }) {
  if (!items.length) return <EmptyState>{empty}</EmptyState>;
  return (
    <ul>
      {items.map((item) => (
        <li key={item.id} style={{ borderTop: "1px solid var(--paper-line)" }}>
          {renderRow(item)}
        </li>
      ))}
    </ul>
  );
}

export function QueueRow({ href, title, meta, aside, badge }) {
  return (
    <Link href={href} className="flex items-center gap-4 -mx-2 px-2 py-3.5 hover:bg-[color:var(--bg-soft)]">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
          <span className="max-w-full text-[14.5px] font-medium text-slate-800 truncate">{title}</span>
          {badge && <span className="max-w-full">{badge}</span>}
        </div>
        {meta && <div className="text-[12.5px] text-slate-500 mt-0.5 truncate">{meta}</div>}
      </div>
      {aside && <div className="shrink-0 text-[12.5px] text-slate-500">{aside}</div>}
      <span className="shrink-0 text-slate-400">
        <Icon name="chevron-right" size={16} />
      </span>
    </Link>
  );
}

export function Chip({ children, tone = "muted" }) {
  const tones = {
    good: { bg: "var(--accent-softer)", color: "var(--accent)", border: "var(--accent-line)" },
    bad: { bg: "#FEF2F2", color: "#DC2626", border: "#FECACA" },
    warn: { bg: "#FFFBEB", color: "#92400E", border: "#FDE68A" },
    muted: { bg: "var(--bg-soft)", color: "var(--ink-muted)", border: "var(--paper-line)" },
  };
  const t = tones[tone] ?? tones.muted;
  return (
    <span
      className="inline-flex items-center text-[11.5px] font-medium whitespace-nowrap"
      style={{ background: t.bg, color: t.color, border: `1px solid ${t.border}`, borderRadius: 999, padding: "2px 9px" }}
    >
      {children}
    </span>
  );
}

/**
 * Shown in place of the decision controls once an item is no longer pending.
 * `last` is the latest History row for the item, when there is one; items
 * decided before 0074 (by email link) have none.
 */
export function DecidedNote({ text, last }) {
  return (
    <div
      className="flex items-start gap-2.5 text-[14px]"
      style={{ background: "var(--desk)", color: "var(--ink-muted)", border: "1px solid var(--paper-line)", borderRadius: 4, padding: "14px 16px" }}
    >
      <span className="mt-0.5">
        <Icon name="info" size={17} />
      </span>
      <div>
        <div className="font-medium">{text}</div>
        {last && (
          <div className="text-[13px] mt-0.5">
            {ACTION_LABELS[last.action] || last.action} by {last.admin_name || "an admin"} on {formatDateTime(last.created_at)}
            {last.reason ? `. Note: "${last.reason}"` : ""}
          </div>
        )}
      </div>
    </div>
  );
}

// "Imported avatar from URL" -> "imported avatar from URL": only the first
// letter, so an acronym in a label keeps its case.
const lowerFirst = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/** History rows, shared by /admin/history, the overview and the user page. */
export function HistoryList({ rows, empty = "Nothing yet." }) {
  if (!rows.length) return <EmptyState>{empty}</EmptyState>;
  return (
    <ul>
      {rows.map((row) => {
        const href = historyTargetHref(row);
        return (
          <li key={row.id} className="py-3" style={{ borderTop: "1px solid var(--paper-line)" }}>
            <div className="flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-3">
              <div className="min-w-0 flex-1 text-[14px] text-slate-800">
                <span className="font-medium">{row.admin_name || "Former admin"}</span>{" "}
                <span className="text-slate-600">{lowerFirst(ACTION_LABELS[row.action] || row.action)}</span>
                {row.target_label && (
                  <>
                    {": "}
                    {href ? (
                      <Link href={href} className="hover:underline" style={{ color: "var(--accent)" }}>
                        {row.target_label}
                      </Link>
                    ) : (
                      <span>{row.target_label}</span>
                    )}
                  </>
                )}
              </div>
              <div className="shrink-0 text-[12.5px] text-slate-400">{formatDateTime(row.created_at)}</div>
            </div>
            {row.reason && <div className="text-[13px] text-slate-500 mt-1 whitespace-pre-wrap">Note: {row.reason}</div>}
            {row.action === "managed_tutor_published" && (
              <div className="text-[13px] text-slate-500 mt-1">
                Badge: {row.details?.marks ? "marks verified seal" : "verified tick"}
              </div>
            )}
            {row.action === "managed_avatar_imported" && row.details?.source_url && (
              <div className="text-[13px] text-slate-500 mt-1 break-all">Source: {row.details.source_url}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
