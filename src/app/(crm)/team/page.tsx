import { Suspense } from "react";
import { FutureModuleView } from "@/components/layout/FutureModuleView";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { PERMISSIONS } from "@/shared/auth/permissions";

export default function TeamPage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <FutureModuleView
        title="Mi equipo"
        description="Administración de brokers, roles dinámicos por organización y matriz de permisos granulares."
        permission={PERMISSIONS.TEAM_MANAGE}
      />
    </Suspense>
  );
}
