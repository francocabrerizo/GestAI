import { Suspense } from "react";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { MaintenanceWorkspace } from "@/features/maintenance/components/MaintenanceWorkspace";

export default function MaintenancePage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <MaintenanceWorkspace />
    </Suspense>
  );
}
