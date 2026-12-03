export function PageLoadingSkeleton() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="h-5 w-40 animate-pulse rounded-full bg-zinc-200/70 dark:bg-white/[0.06]" />
        <div className="h-8 w-64 animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-white/[0.06]" />
      </div>
      <div className="h-64 animate-pulse rounded-3xl border border-zinc-200/70 bg-white dark:border-white/[0.06] dark:bg-[#111313]" />
    </div>
  );
}
