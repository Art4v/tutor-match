import { ProfileSkeleton } from "@/components/Skeleton";

// Covers both the public profile and the owner's editor, which share this route.
export default function Loading() {
  return <ProfileSkeleton />;
}
