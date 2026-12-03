import { Suspense } from "react";
import { DashboardView } from "@/features/dashboard/components/DashboardView";

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="h-4 w-36 animate-pulse rounded-full bg-zinc-200/70 dark:bg-white/[0.06]" />
        <div className="h-8 w-64 animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-white/[0.06]" />
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <div className="h-36 animate-pulse rounded-3xl border border-zinc-200/70 bg-white dark:border-white/[0.06] dark:bg-[#111313]" />
        <div className="h-36 animate-pulse rounded-3xl border border-zinc-200/70 bg-white dark:border-white/[0.06] dark:bg-[#111313]" />
        <div className="h-36 animate-pulse rounded-3xl border border-zinc-200/70 bg-white dark:border-white/[0.06] dark:bg-[#111313]" />
      </div>
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="h-80 animate-pulse rounded-3xl border border-zinc-200/70 bg-white lg:col-span-7 dark:border-white/[0.06] dark:bg-[#111313]" />
        <div className="h-80 animate-pulse rounded-3xl border border-zinc-200/70 bg-white lg:col-span-5 dark:border-white/[0.06] dark:bg-[#111313]" />
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardView />
    </Suspense>
  );
}
