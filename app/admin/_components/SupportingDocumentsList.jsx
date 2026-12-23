import { Icon } from "@/components/Icon";

/**
 * A tutor's private supporting documents (0079) and links (0086). File links
 * last 1 hour; reload for fresh ones. Links are tutor-supplied, so they are
 * shown raw and opened with no referrer or opener.
 */
export function SupportingDocumentsList({ docs, links = [] }) {
  if (docs.length === 0 && links.length === 0) {
    return <p className="text-[13.5px] text-slate-500">Nothing was attached.</p>;
  }
  return (
    <ul className="space-y-1.5">
      {docs.map((d) => (
        <li key={d.id} className="flex items-center gap-2 text-[13.5px]">
          <Icon name="file-text" size={14} className="text-slate-400 shrink-0" />
          {d.url ? (
            <a href={d.url} target="_blank" rel="noopener noreferrer" className="truncate" style={{ color: "var(--accent)" }}>
              {d.fileName}
            </a>
          ) : (
            <span className="truncate text-slate-700">{d.fileName} (unavailable)</span>
          )}
        </li>
      ))}
      {links.map((l) => (
        <li key={l.id} className="flex items-center gap-2 text-[13.5px] min-w-0">
          <Icon name="globe" size={14} className="text-slate-400 shrink-0" />
          <a href={l.url} target="_blank" rel="noopener noreferrer nofollow" className="break-all" style={{ color: "var(--accent)" }}>
            {l.label || l.url}
          </a>
        </li>
      ))}
    </ul>
  );
}
