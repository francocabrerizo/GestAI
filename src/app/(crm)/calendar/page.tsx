import { Suspense } from "react";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { CalendarOverview } from "@/features/calendar/components/CalendarOverview";

export default function CalendarPage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <CalendarOverview />
    </Suspense>
  );
}
