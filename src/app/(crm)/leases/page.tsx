import { Suspense } from "react";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { LeasesWorkspace } from "@/features/contracts/components/LeasesWorkspace";

export default function LeasesPage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <LeasesWorkspace />
    </Suspense>
  );
}
