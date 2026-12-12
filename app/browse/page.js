import { cookies } from "next/headers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  getTutorsForBrowse,
  getSubjects,
  getSchools,
} from "@/lib/supabase/tutors";
import { getSavedTutorIds } from "@/lib/supabase/saved";
import { isStateCode } from "@/lib/states";
import { Button } from "@/components/ui";
import { DeskBackdrop } from "@/components/DeskBackdrop";
import { BrowseFilters, BrowseSortAndChips } from "./BrowseFilters";
import { BrowseResultsGrid } from "./BrowseResultsGrid";
import { BrowsePendingProvider, BrowsePendingRegion, BrowseLink } from "./BrowsePending";

export const metadata = { title: "Browse" };

const PAGE_SIZE = 24;

function asArray(v) {
  if (Array.isArray(v)) return v;
  if (v == null || v === "") return [];
  return [v];
}

function parseNumber(v) {
  if (v == null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export default async function BrowsePage({ searchParams }) {
  const supabase = createSupabaseServerClient();

  const subjectSlugs = asArray(searchParams.subject);
  const schoolSlugs = asArray(searchParams.school);
  // Validated up front so a junk ?state= is ignored rather than filtering the
  // results down to nothing.
  const states = asArray(searchParams.state).filter(isStateCode);
  const q = (searchParams.q ?? "").toString();
  const name = (searchParams.name ?? "").toString();
  const lat = parseNumber(searchParams.lat);
  const lng = parseNumber(searchParams.lng);
  const place = (searchParams.place ?? "").toString();
  const atarMin = parseNumber(searchParams.atarMin);
  const rateMax = parseNumber(searchParams.rateMax);
  const yearLevels = asArray(searchParams.year)
    .map(Number)
    .filter((n) => Number.isFinite(n));
  const modes = asArray(searchParams.mode);
  // "Marks verified only" (0083) is OFF by default; `?marks=1` turns it on.
  // The old `?verified=0` opt-out is gone: /browse never lists an unapproved
  // tutor, so a leftover param is simply ignored.
  const sealOnly = searchParams.marks === "1";
  const page = Math.max(1, parseNumber(searchParams.page) ?? 1);
  // Per-page-load shuffle seed for the equal-score tie-break. middleware.js
  // mints the `browse_seed` cookie before this renders (fresh on a hard load,
  // kept across paging and filter changes). 0 only if cookies are blocked.
  const seed = parseNumber(cookies().get("browse_seed")?.value) ?? 0;

  // "Saved" filter — when on, resolve the signed-in student's saved tutor ids
  // server-side (RLS scopes them to the caller) and restrict results to them.
  // `null` when off. A logged-out/tutor visitor resolves to `[]` → no results,
  // matching the fact that only students can save (the toggle is student-only).
  const savedOnly = searchParams.saved === "1";
  let savedIds = null;
  if (savedOnly) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    savedIds = user ? await getSavedTutorIds(supabase, user.id) : [];
  }

  const [{ tutors, total }, subjectCatalog, schoolCatalog] = await Promise.all([
    getTutorsForBrowse(supabase, {
      q: q || undefined,
      name: name || undefined,
      subjectSlugs,
      schoolSlugs,
      states,
      lat,
      lng,
      atarMin,
      rateMax,
      yearLevels,
      modes,
      sealOnly,
      savedIds,
      page,
      pageSize: PAGE_SIZE,
      seed,
    }),
    getSubjects(supabase),
    getSchools(supabase),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const filterState = {
    name: name || null,
    subjectSlugs,
    schoolSlugs,
    states,
    place: place || null,
    lat,
    lng,
    modes,
    atarMin,
    rateMax,
    yearLevels,
    sealOnly,
    savedOnly,
  };

  return (
    <div className="desk-surface bleed-under-nav relative">
      {/* Same cream desk + floating stationery as the featured section.
          Negative z keeps it behind the content without needing overflow-hidden
          (which would break the sticky filter sidebar). */}
      <DeskBackdrop className="-z-10" />
      <div className="max-w-[1400px] mx-auto px-6 py-8">
        <BrowsePendingProvider>
          <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-8">
            <BrowseFilters
              filters={filterState}
              catalog={subjectCatalog}
              schoolCatalog={schoolCatalog}
              totalCount={total}
              searchQuery={q}
            />

            <div className="min-w-0">
              <BrowseSortAndChips
                filters={filterState}
                catalog={subjectCatalog}
                schoolCatalog={schoolCatalog}
              />

              <BrowsePendingRegion>
                {tutors.length === 0 ? (
                  <EmptyState />
                ) : (
                  <BrowseResultsGrid tutors={tutors} savedOnly={savedOnly} />
                )}

                {tutors.length > 0 && totalPages > 1 && (
                  <Pagination
                    page={page}
                    totalPages={totalPages}
                    searchParams={searchParams}
                  />
                )}
              </BrowsePendingRegion>
            </div>
          </div>
        </BrowsePendingProvider>
      </div>
    </div>
  );
}

// Empty list: one line of text and one action link. No icon tile, no dashed
// box.
function EmptyState() {
  return (
    <div className="border-t border-[color:var(--paper-line)] pt-6">
      <p className="text-[14px] text-[color:var(--ink-muted)]">
        No tutors match those filters. Try widening your ATAR range or removing a subject.
      </p>
      <BrowseLink href="/browse" className="inline-block text-[14px] font-medium mt-2" style={{ color: "var(--accent)" }}>
        Clear all filters
      </BrowseLink>
    </div>
  );
}

function pageHref(searchParams, page) {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (key === "page") continue;
    if (value == null) continue;
    if (Array.isArray(value)) value.forEach((v) => sp.append(key, v));
    else sp.set(key, String(value));
  }
  if (page > 1) sp.set("page", String(page));
  const qs = sp.toString();
  return qs ? `/browse?${qs}` : "/browse";
}

function Pagination({ page, totalPages, searchParams }) {
  // Render up to 5 numbered pages, centered on current.
  const windowSize = 5;
  let start = Math.max(1, page - Math.floor(windowSize / 2));
  let end = Math.min(totalPages, start + windowSize - 1);
  start = Math.max(1, end - windowSize + 1);
  const pages = [];
  for (let p = start; p <= end; p++) pages.push(p);

  return (
    <div className="flex items-center justify-center gap-2 mt-12">
      {page > 1 ? (
        <BrowseLink href={pageHref(searchParams, page - 1)}>
          <Button variant="outline" size="sm" icon="chevron-left">Prev</Button>
        </BrowseLink>
      ) : (
        <Button variant="outline" size="sm" icon="chevron-left" disabled>Prev</Button>
      )}

      {pages.map((p) => (
        <BrowseLink
          key={p}
          href={pageHref(searchParams, p)}
          className="w-9 h-9 text-[13px] font-medium rounded-md inline-flex items-center justify-center transition-colors"
          style={{
            background: p === page ? "var(--accent)" : "transparent",
            color: p === page ? "#fff" : "var(--ink-muted)",
            border: p === page ? "1px solid var(--accent)" : "1px solid var(--paper-line)",
          }}
        >
          {p}
        </BrowseLink>
      ))}

      {end < totalPages && <span className="text-slate-400 px-1">…</span>}

      {page < totalPages ? (
        <BrowseLink href={pageHref(searchParams, page + 1)}>
          <Button variant="outline" size="sm" iconRight="chevron-right">Next</Button>
        </BrowseLink>
      ) : (
        <Button variant="outline" size="sm" iconRight="chevron-right" disabled>Next</Button>
      )}
    </div>
  );
}
