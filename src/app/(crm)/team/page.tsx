import { Suspense } from "react";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { TeamWorkspace } from "@/features/iam/components/TeamWorkspace";

export default function TeamPage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <TeamWorkspace />
    </Suspense>
  );
}
