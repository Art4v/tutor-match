import { Bone, SkeletonStatus } from "@/components/Skeleton";

// Matches /messages: the conversation list beside the thread from lg.
export default function Loading() {
  return (
    <SkeletonStatus className="bg-white">
      <div className="mx-auto max-w-[1128px] grid grid-cols-1 lg:grid-cols-[360px_1fr] border-t border-[color:var(--paper-line)] lg:border-x min-h-[70vh]">
        <ul className="lg:border-r border-[color:var(--paper-line)]">
          {Array.from({ length: 7 }, (_, i) => (
            <li key={i} className="border-b border-[color:var(--paper-line)] flex items-center gap-3 px-4 py-3">
              <Bone className="rounded-full w-11 h-11 shrink-0" />
              <div className="min-w-0 flex-1 flex flex-col gap-2">
                <Bone className="h-4 w-32" />
                <Bone className="h-3 w-48 max-w-full" />
              </div>
            </li>
          ))}
        </ul>
        <div className="hidden lg:block" />
      </div>
    </SkeletonStatus>
  );
}
