import { Suspense } from "react";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { PipelineWorkspace } from "@/features/deals/components/PipelineWorkspace";

export default function PipelinePage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <PipelineWorkspace />
    </Suspense>
  );
}
