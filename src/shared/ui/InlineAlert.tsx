"use client";

import { AlertCircle, AlertTriangle, CheckCircle2, X } from "lucide-react";
import { cn } from "@/shared/lib/cn";

interface InlineAlertProps {
  variant: "error" | "success" | "warning";
  message: string;
  onDismiss?: () => void;
  className?: string;
}

const VARIANT_CLASSES = {
  error:
    "border-red-500/25 bg-red-500/10 text-red-700 dark:border-red-400/25 dark:bg-red-500/12 dark:text-red-300",
  success:
    "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200",
  warning:
    "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200",
} as const;

export function InlineAlert({
  variant,
  message,
  onDismiss,
  className,
}: InlineAlertProps) {
  const Icon =
    variant === "error"
      ? AlertCircle
      : variant === "success"
        ? CheckCircle2
        : AlertTriangle;

  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start justify-between gap-2.5 rounded-2xl border px-4 py-3 text-xs leading-relaxed",
        VARIANT_CLASSES[variant],
        className
      )}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
        <span className="min-w-0 break-words">{message}</span>
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Descartar aviso"
          className="shrink-0 rounded-full p-0.5 opacity-75 transition-opacity hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}
