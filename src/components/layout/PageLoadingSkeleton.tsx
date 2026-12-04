export function PageLoadingSkeleton() {
  return (
    <div
      className="space-y-6"
      aria-busy="true"
      aria-label="Cargando módulo"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="h-3.5 w-32 animate-pulse rounded-full bg-emerald-500/15" />
          <div className="h-8 w-56 animate-pulse rounded-xl bg-[var(--bg-surface)]" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-9 w-28 animate-pulse rounded-full bg-[var(--bg-surface)]" />
          <div className="h-9 w-36 animate-pulse rounded-full bg-emerald-500/20" />
        </div>
      </div>

      {/* Top 7 + 5 elevated tonal skeleton */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-7">
          <div className="h-4 w-40 animate-pulse rounded-full bg-[var(--bg-inset)]" />
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="h-28 animate-pulse rounded-2xl bg-[var(--bg-inset)]" />
            <div className="h-28 animate-pulse rounded-2xl bg-[var(--bg-inset)]" />
          </div>
        </div>
        <div className="h-48 animate-pulse rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-5" />
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="h-72 animate-pulse rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-7" />
        <div className="h-72 animate-pulse rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-5" />
      </div>
    </div>
  );
}
