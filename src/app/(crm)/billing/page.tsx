import { Suspense } from "react";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { BillingWorkspace } from "@/features/billing/components/BillingWorkspace";

export default function BillingPage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <BillingWorkspace />
    </Suspense>
  );
}
