import { Suspense } from "react";
import { DashboardView } from "@/features/dashboard/components/DashboardView";

function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Cargando Dashboard">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="h-3.5 w-36 animate-pulse rounded-full bg-emerald-500/15" />
          <div className="h-8 w-64 animate-pulse rounded-xl bg-[var(--bg-surface)]" />
        </div>
        <div className="h-7 w-28 animate-pulse rounded-full bg-[var(--bg-surface)]" />
      </div>

      {/* Top 7 + 5 KPIs + Gauge skeleton */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 lg:col-span-7">
          <div className="h-4 w-44 animate-pulse rounded-full bg-[var(--bg-inset)]" />
          <div className="mt-5 grid gap-3.5 sm:grid-cols-2">
            <div className="h-36 animate-pulse rounded-2xl bg-[var(--bg-inset)]" />
            <div className="h-36 animate-pulse rounded-2xl bg-[var(--bg-inset)]" />
          </div>
        </div>
        <div className="h-60 animate-pulse rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 lg:col-span-5" />
      </div>

      {/* Bottom 7 + 5 Tasks + Schedule skeleton */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="h-80 animate-pulse rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-7" />
        <div className="h-80 animate-pulse rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-5" />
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
