import type { ReactNode } from "react";
import { cn } from "@/shared/lib/cn";

export type BadgeVariant =
  | "emerald"
  | "solid"
  | "neutral"
  | "amber"
  | "danger";

interface BadgeProps {
  variant?: BadgeVariant;
  dot?: boolean;
  mono?: boolean;
  className?: string;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  emerald:
    "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/12 dark:text-emerald-300",
  solid:
    "border-transparent bg-emerald-600 text-white dark:bg-emerald-400 dark:text-[#090A0A]",
  neutral:
    "border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)]",
  amber:
    "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/12 dark:text-amber-300",
  danger:
    "border-red-500/25 bg-red-500/10 text-red-700 dark:border-red-400/25 dark:bg-red-500/12 dark:text-red-300",
};

const DOT_CLASSES: Record<BadgeVariant, string> = {
  emerald: "bg-emerald-500 dark:bg-emerald-400",
  solid: "bg-white dark:bg-[#090A0A]",
  neutral: "bg-zinc-400 dark:bg-zinc-500",
  amber: "bg-amber-500 dark:bg-amber-400",
  danger: "bg-red-500 dark:bg-red-400",
};

export function Badge({
  variant = "neutral",
  dot = false,
  mono = false,
  className,
  children,
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
        mono && "font-mono tabular-nums",
        VARIANT_CLASSES[variant],
        className
      )}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className={cn("h-1.5 w-1.5 shrink-0 rounded-full", DOT_CLASSES[variant])}
        />
      ) : null}
      {children}
    </span>
  );
}
