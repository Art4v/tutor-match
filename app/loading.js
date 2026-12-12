import { Bone, SkeletonStatus } from "@/components/Skeleton";

// Fallback skeleton for every route without a loading.js of its own,
// including the home page. A neutral column: heading, lead, then a few blocks.
export default function Loading() {
  return (
    <SkeletonStatus className="max-w-[1128px] mx-auto px-6 pt-16 pb-24 min-h-[70vh]">
      <Bone className="h-10 w-72 max-w-full" />
      <Bone className="h-4 w-[520px] max-w-full mt-5" />
      <Bone className="h-4 w-[420px] max-w-full mt-2" />
      <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-6">
        <Bone className="h-40 w-full" />
        <Bone className="h-40 w-full" />
        <Bone className="h-40 w-full" />
      </div>
    </SkeletonStatus>
  );
}
