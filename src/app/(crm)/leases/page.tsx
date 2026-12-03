import { Suspense } from "react";
import { FutureModuleView } from "@/components/layout/FutureModuleView";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { PERMISSIONS } from "@/shared/auth/permissions";

export default function LeasesPage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <FutureModuleView
        title="Alquileres"
        description="Contratos activos, actualizaciones de canon, cobranzas mensuales y liquidaciones a propietarios."
        permission={PERMISSIONS.LEASES_READ}
      />
    </Suspense>
  );
}
