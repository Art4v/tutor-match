import { Bone, SkeletonStatus } from "@/components/Skeleton";

// Matches /blog: heading and lead, then the two-up grid of article cards.
export default function Loading() {
  return (
    <SkeletonStatus className="bg-[color:var(--paper-card)]">
      <div className="max-w-[1128px] mx-auto px-6 pt-24 pb-20">
        <Bone className="h-6 w-48" />
        <Bone className="h-11 w-[420px] max-w-full mt-3" />
        <Bone className="h-4 w-[600px] max-w-full mt-5" />
        <Bone className="h-4 w-[480px] max-w-full mt-2" />
        <div className="mt-16 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-14">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i}>
              <Bone className="w-full aspect-[16/10]" />
              <Bone className="h-4 w-48 mt-5" />
              <Bone className="h-7 w-4/5 mt-3" />
              <Bone className="h-4 w-full mt-3" />
            </div>
          ))}
        </div>
      </div>
    </SkeletonStatus>
  );
}
