import { Suspense } from "react";
import { FutureModuleView } from "@/components/layout/FutureModuleView";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { PERMISSIONS } from "@/shared/auth/permissions";

export default function ChatPage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <FutureModuleView
        title="Chat"
        description="Bandeja centralizada de conversaciones con clientes y seguimiento operativo."
        permission={PERMISSIONS.CHAT_WRITE}
      />
    </Suspense>
  );
}
