import { Suspense } from "react";
import { FutureModuleView } from "@/components/layout/FutureModuleView";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { PERMISSIONS } from "@/shared/auth/permissions";

export default function ContactsPage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <FutureModuleView
        title="Contactos"
        description="Directorio unificado de propietarios, inquilinos, interesados y garantes."
        permission={PERMISSIONS.CONTACTS_READ}
      />
    </Suspense>
  );
}
