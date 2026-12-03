import { Suspense } from "react";
import { FutureModuleView } from "@/components/layout/FutureModuleView";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { PERMISSIONS } from "@/shared/auth/permissions";

export default function MaintenancePage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <FutureModuleView
        title="Mantenimiento"
        description="Incidencias de inmuebles, presupuestos de contratistas y seguimiento de obra."
        permission={PERMISSIONS.MAINTENANCE_WRITE}
      />
    </Suspense>
  );
}
