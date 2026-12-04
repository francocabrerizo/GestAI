"use client";

import type { ReactNode } from "react";
import { cn } from "@/shared/lib/cn";

interface TooltipProps {
  label: string;
  shortcut?: string;
  side?: "right" | "top" | "bottom";
  disabled?: boolean;
  children: ReactNode;
  className?: string;
}

const SIDE_CLASSES = {
  right: "left-full top-1/2 ml-2.5 -translate-y-1/2",
  top: "bottom-full left-1/2 mb-2 -translate-x-1/2",
  bottom: "top-full left-1/2 mt-2 -translate-x-1/2",
} as const;

/**
 * Tooltip liviano CSS + teclado (hover y focus-within) para el rail colapsado
 * y botones de ícono compacto. Cero dependencias externas ni shift de layout.
 */
export function Tooltip({
  label,
  shortcut,
  side = "right",
  disabled = false,
  children,
  className,
}: TooltipProps) {
  if (disabled) {
    return <>{children}</>;
  }

  return (
    <div className={cn("group/tip relative inline-flex", className)}>
      {children}
      <span
        role="tooltip"
        className={cn(
          "pointer-events-none invisible absolute z-50 flex items-center gap-2 whitespace-nowrap rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-primary)] opacity-0 shadow-[0_12px_28px_-10px_rgba(0,0,0,0.4)] transition-all duration-150",
          "group-hover/tip:visible group-hover/tip:opacity-100 group-focus-within/tip:visible group-focus-within/tip:opacity-100",
          SIDE_CLASSES[side]
        )}
      >
        <span>{label}</span>
        {shortcut ? (
          <kbd className="rounded-md bg-[var(--bg-inset)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
            {shortcut}
          </kbd>
        ) : null}
      </span>
    </div>
  );
}
