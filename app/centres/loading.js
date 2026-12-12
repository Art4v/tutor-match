import { DeskBackdrop } from "@/components/DeskBackdrop";
import { Bone, SkeletonStatus, TutorRowListSkeleton, FilterSidebarSkeleton } from "@/components/Skeleton";

// Same layout as /browse: filter sidebar beside a ruled list of centres.
export default function Loading() {
  return (
    <SkeletonStatus className="desk-surface bleed-under-nav relative">
      <DeskBackdrop className="-z-10" />
      <div className="max-w-[1400px] mx-auto px-6 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-8">
          <FilterSidebarSkeleton groups={3} />
          <div className="min-w-0">
            <Bone className="h-5 w-32 mb-4" />
            <TutorRowListSkeleton count={6} />
          </div>
        </div>
      </div>
    </SkeletonStatus>
  );
}
