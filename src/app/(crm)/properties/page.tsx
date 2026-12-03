import { Suspense } from "react";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { PropertiesWorkspace } from "@/features/properties/components/PropertiesWorkspace";

export default function PropertiesPage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <PropertiesWorkspace />
    </Suspense>
  );
}
