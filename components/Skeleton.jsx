// Loading skeletons for the routes' loading.js files. Next shows a route's
// loading.js the instant a link to it is clicked (it is prefetched with the
// link), so these are what make a click feel immediate while the server
// renders the real page.
//
// Server-safe (no hooks). Each skeleton mirrors its page's container widths
// and column grid so nothing jumps when the real content replaces it. Colour
// and pulse come from `.skeleton` in app/globals.css.

/** One placeholder block. Size and shape come from `className`. */
export function Bone({ className = "", style }) {
  return <span aria-hidden="true" className={`skeleton block ${className}`} style={style} />;
}

/** Wraps a skeleton so assistive tech hears one "Loading" instead of nothing. */
export function SkeletonStatus({ children, className = "" }) {
  return (
    <div role="status" aria-busy="true" className={className}>
      <span className="sr-only">Loading</span>
      {children}
    </div>
  );
}

/** Matches the default (`full`) TutorRow: photo | details | rate. */
export function TutorRowSkeleton() {
  return (
    <div className="grid grid-cols-[56px_minmax(0,1fr)] sm:grid-cols-[72px_minmax(0,1fr)_auto] gap-x-4 py-4">
      <Bone className="rounded-full w-14 h-14 sm:w-[72px] sm:h-[72px]" />
      <div className="min-w-0 flex flex-col gap-2 pt-1">
        <Bone className="h-5 w-40" />
        <Bone className="h-4 w-3/4" />
        <Bone className="h-4 w-1/2" />
        <Bone className="h-4 w-2/3" />
      </div>
      <div className="hidden sm:flex flex-col items-end gap-1.5 pt-1">
        <Bone className="h-6 w-14" />
        <Bone className="h-3 w-12" />
      </div>
    </div>
  );
}

/** A ruled list of row skeletons; the list draws the rules, like the real one. */
export function TutorRowListSkeleton({ count = 6 }) {
  return (
    <ul className="border-t border-[color:var(--paper-line)]">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="border-b border-[color:var(--paper-line)]">
          <TutorRowSkeleton />
        </li>
      ))}
    </ul>
  );
}

/** A section: heading, then a few lines of text, then the section rule. */
export function SectionSkeleton({ lines = 3 }) {
  return (
    <div className="py-6 border-b border-[color:var(--paper-line)]">
      <Bone className="h-6 w-36 mb-4" />
      <div className="flex flex-col gap-2">
        {Array.from({ length: lines }, (_, i) => (
          <Bone key={i} className={`h-4 ${i === lines - 1 ? "w-2/3" : "w-full"}`} />
        ))}
      </div>
    </div>
  );
}

/** The /browse and /centres filter sidebar: a heading and a stack of filter boxes. */
export function FilterSidebarSkeleton({ groups = 5 }) {
  return (
    <div className="hidden lg:flex flex-col gap-5">
      <Bone className="h-7 w-40" />
      {Array.from({ length: groups }, (_, i) => (
        <div key={i} className="flex flex-col gap-2">
          <Bone className="h-4 w-24" />
          <Bone className="h-10 w-full" />
        </div>
      ))}
    </div>
  );
}

/**
 * Profile layout shared by /tutor/[slug] and /centres/[slug]: header with a
 * photo, then a main column of sections beside a 360px sidebar.
 * `square` gives the company page its square logo instead of a round photo.
 */
export function ProfileSkeleton({ square = false }) {
  return (
    <SkeletonStatus className="bg-[color:var(--paper-card)] bleed-under-nav relative overflow-hidden">
      <div className="relative z-10 max-w-[1128px] mx-auto px-6 pt-6 pb-24">
        <div className="border-b border-[color:var(--paper-line)] pb-6 flex items-center gap-5">
          <Bone className={`w-[112px] h-[112px] shrink-0 ${square ? "" : "rounded-full"}`} />
          <div className="min-w-0 flex-1 flex flex-col gap-2.5">
            <Bone className="h-8 w-56 max-w-full" />
            <Bone className="h-4 w-80 max-w-full" />
            <Bone className="h-4 w-44" />
          </div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-x-12 items-start">
          <div className="min-w-0">
            <SectionSkeleton lines={5} />
            <SectionSkeleton lines={3} />
            <SectionSkeleton lines={3} />
          </div>
          <div className="min-w-0 pt-6 hidden lg:block">
            <Bone className="h-[220px] w-full" />
            <SectionSkeleton lines={2} />
          </div>
        </div>
      </div>
    </SkeletonStatus>
  );
}
