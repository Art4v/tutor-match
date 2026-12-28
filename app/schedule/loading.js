import { Bone, SkeletonStatus } from "@/components/Skeleton";

export default function Loading() {
  return (
    <SkeletonStatus className="max-w-[1040px] mx-auto px-4 sm:px-6 py-10 sm:py-14 min-h-[70vh]">
      <Bone className="h-9 w-44" />
      <Bone className="h-10 w-full mt-6" />
      <Bone className="h-[420px] w-full mt-6" />
    </SkeletonStatus>
  );
}
