import { Bone, SkeletonStatus } from "@/components/Skeleton";

// Matches the article page: header across both columns, then the body beside
// the 240px contents rail.
export default function Loading() {
  return (
    <SkeletonStatus className="bg-[color:var(--paper-card)]">
      <div className="max-w-[1040px] mx-auto px-6 pt-16 pb-20">
        <div className="mt-8">
          <Bone className="h-4 w-28 mb-3" />
          <Bone className="h-11 w-[760px] max-w-full" />
          <Bone className="h-4 w-64 mt-5" />
          <Bone className="h-4 w-[600px] max-w-full mt-8" />
          <Bone className="h-4 w-[520px] max-w-full mt-2" />
        </div>
        <div className="mt-10 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_240px] gap-x-12 gap-y-10">
          <div className="min-w-0 lg:order-1 flex flex-col gap-2">
            <Bone className="h-7 w-56 mb-2" />
            {Array.from({ length: 8 }, (_, i) => (
              <Bone key={i} className={`h-4 ${i % 4 === 3 ? "w-2/3" : "w-full"}`} />
            ))}
          </div>
          <div className="hidden lg:flex lg:order-2 flex-col gap-2">
            <Bone className="h-4 w-24 mb-1" />
            <Bone className="h-4 w-40" />
            <Bone className="h-4 w-36" />
            <Bone className="h-4 w-44" />
          </div>
        </div>
      </div>
    </SkeletonStatus>
  );
}
