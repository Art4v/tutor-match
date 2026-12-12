import { DeskBackdrop } from "@/components/DeskBackdrop";
import { Bone, SkeletonStatus, TutorRowListSkeleton, FilterSidebarSkeleton } from "@/components/Skeleton";

// Shown on arrival at /browse from another page. Filter, sort and page changes
// within /browse keep the current results and fade them instead
// (BrowsePending.jsx), because the router does not show this for them.
export default function Loading() {
  return (
    <SkeletonStatus className="desk-surface bleed-under-nav relative">
      <DeskBackdrop className="-z-10" />
      <div className="max-w-[1400px] mx-auto px-6 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-8">
          <FilterSidebarSkeleton />
          <div className="min-w-0">
            <div className="flex items-center justify-between mb-4">
              <Bone className="h-5 w-32" />
              <Bone className="h-9 w-40" />
            </div>
            <TutorRowListSkeleton count={8} />
          </div>
        </div>
      </div>
    </SkeletonStatus>
  );
}
