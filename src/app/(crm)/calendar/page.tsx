import { Suspense } from "react";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { CalendarOverview } from "@/features/calendar/components/CalendarOverview";

interface CalendarPageProps {
  searchParams: Promise<{
    dealId?: string;
    contactId?: string;
    propertyId?: string;
  }>;
}

export default async function CalendarPage({
  searchParams,
}: CalendarPageProps) {
  const params = await searchParams;

  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <CalendarOverview
        initialDealId={params.dealId}
        initialContactId={params.contactId}
        initialPropertyId={params.propertyId}
      />
    </Suspense>
  );
}
