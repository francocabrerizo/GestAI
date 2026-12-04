import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/shared/lib/cn";

interface SurfaceCardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  padding?: "none" | "sm" | "md" | "lg";
}

const PADDING_MAP = {
  none: "",
  sm: "p-4",
  md: "p-5",
  lg: "p-6",
} as const;

/**
 * Superficie elevada principal (Nivel 1: #131615 Dark / #FFFFFF Light).
 * Usa elevación tonal mate y borde hairline casi imperceptible.
 */
export function SurfaceCard({
  children,
  padding = "lg",
  className,
  ...props
}: SurfaceCardProps) {
  return (
    <div
      className={cn(
        "rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]",
        "shadow-[0_1px_2px_rgba(12,15,14,0.03),0_10px_28px_-18px_rgba(12,15,14,0.10)] dark:shadow-none",
        PADDING_MAP[padding],
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

interface InsetTileProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  interactive?: boolean;
  padding?: "sm" | "md" | "lg";
}

const INSET_PADDING_MAP = {
  sm: "p-3",
  md: "p-4",
  lg: "p-5",
} as const;

/**
 * Sub-tarjeta rehundida (Nivel Inset: #0B0D0C Dark / #F1F5F3 Light).
 * Vive dentro de un SurfaceCard para crear profundidad sin "cajas dentro de cajas".
 */
export function InsetTile({
  children,
  interactive = false,
  padding = "md",
  className,
  ...props
}: InsetTileProps) {
  return (
    <div
      className={cn(
        "rounded-2xl bg-[var(--bg-inset)] ring-1 ring-inset ring-[var(--border-subtle)]",
        interactive &&
          "transition-all duration-150 hover:bg-[var(--bg-hover)] hover:ring-[var(--border-strong)] active:scale-[0.99]",
        INSET_PADDING_MAP[padding],
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}
