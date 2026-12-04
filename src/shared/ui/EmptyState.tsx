import type { ReactNode } from "react";
import { cn } from "@/shared/lib/cn";

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}

/**
 * Estado vacío honesto y uniforme para todos los módulos de Gest.
 */
export function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-2xl bg-[var(--bg-inset)] text-center ring-1 ring-inset ring-[var(--border-subtle)]",
        compact ? "px-4 py-8" : "px-6 py-12",
        className
      )}
    >
      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-600 dark:bg-emerald-400/12 dark:text-emerald-400">
        {icon}
      </div>
      <p className="mt-3 text-sm font-semibold text-[var(--text-primary)]">
        {title}
      </p>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-[var(--text-secondary)]">
        {description}
      </p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
