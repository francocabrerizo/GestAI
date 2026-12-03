import { Suspense } from "react";
import { FutureModuleView } from "@/components/layout/FutureModuleView";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { PERMISSIONS } from "@/shared/auth/permissions";

export default function PropertiesPage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <FutureModuleView
        title="Mis propiedades"
        description="Gestión integral del inventario inmobiliario, fichas técnicas y activos multimedia en storage desacoplado."
        permission={PERMISSIONS.PROPERTIES_READ}
      />
    </Suspense>
  );
}
