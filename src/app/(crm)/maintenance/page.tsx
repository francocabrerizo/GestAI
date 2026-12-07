import { Suspense } from "react";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { MaintenanceWorkspace } from "@/features/maintenance/components/MaintenanceWorkspace";

interface MaintenancePageProps {
  searchParams: Promise<{
    workOrderId?: string;
  }>;
}

export default async function MaintenancePage({
  searchParams,
}: MaintenancePageProps) {
  const params = await searchParams;

  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <MaintenanceWorkspace initialWorkOrderId={params.workOrderId} />
    </Suspense>
  );
}
