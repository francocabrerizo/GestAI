import { Suspense } from "react";
import { FutureModuleView } from "@/components/layout/FutureModuleView";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { PERMISSIONS } from "@/shared/auth/permissions";

export default function PipelinePage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <FutureModuleView
        title="Mi embudo"
        description="Tablero comercial de oportunidades, reservas y cierres en curso."
        permission={PERMISSIONS.DEALS_READ}
      />
    </Suspense>
  );
}
