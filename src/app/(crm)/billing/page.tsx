import { Suspense } from "react";
import { FutureModuleView } from "@/components/layout/FutureModuleView";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { PERMISSIONS } from "@/shared/auth/permissions";

export default function BillingPage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <FutureModuleView
        title="Facturación"
        description="Registro centralizado de ingresos, comisiones, liquidaciones, comprobantes y costos vinculados a alquileres y mantenimiento."
        permission={PERMISSIONS.BILLING_READ}
        sliceHint="Módulo listo para Fase 6 · Permisos RBAC activos"
      />
    </Suspense>
  );
}
