import { Suspense } from "react";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { LeasesWorkspace } from "@/features/contracts/components/LeasesWorkspace";

interface LeasesPageProps {
  searchParams: Promise<{
    contractId?: string;
    propertyId?: string;
  }>;
}

export default async function LeasesPage({ searchParams }: LeasesPageProps) {
  const params = await searchParams;

  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <LeasesWorkspace
        initialContractId={params.contractId}
        initialPropertyId={params.propertyId}
      />
    </Suspense>
  );
}
