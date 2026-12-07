import { Suspense } from "react";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { PropertiesWorkspace } from "@/features/properties/components/PropertiesWorkspace";

interface PropertiesPageProps {
  searchParams: Promise<{
    propertyId?: string;
  }>;
}

export default async function PropertiesPage({
  searchParams,
}: PropertiesPageProps) {
  const params = await searchParams;

  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <PropertiesWorkspace initialPropertyId={params.propertyId} />
    </Suspense>
  );
}
