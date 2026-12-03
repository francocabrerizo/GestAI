import { Suspense } from "react";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { AiControlCenter } from "@/features/ai-copilot/components/AiControlCenter";

export default function AiPage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <AiControlCenter />
    </Suspense>
  );
}
