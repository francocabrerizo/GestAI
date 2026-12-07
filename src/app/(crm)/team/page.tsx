import { Suspense } from "react";
import { PageLoadingSkeleton } from "@/components/layout/PageLoadingSkeleton";
import { TeamWorkspace } from "@/features/iam/components/TeamWorkspace";

interface TeamPageProps {
  searchParams: Promise<{
    dm?: string;
  }>;
}

export default async function TeamPage({ searchParams }: TeamPageProps) {
  const params = await searchParams;

  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <TeamWorkspace initialDirectUserId={params.dm} />
    </Suspense>
  );
}
