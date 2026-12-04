"use client";

import { useEffect, useId, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/shared/lib/cn";

let openModalCount = 0;

const MAX_WIDTH_MAP = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-lg",
  xl: "max-w-xl",
  "2xl": "max-w-2xl",
  "3xl": "max-w-3xl",
} as const;

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: keyof typeof MAX_WIDTH_MAP;
  preventClose?: boolean;
  children: ReactNode;
  className?: string;
}

/**
 * Diálogo modal accesible unificado para Gest:
 * - Cierra con tecla Escape y clic en backdrop (salvo `preventClose`).
 * - Bloquea el scroll del body con contador seguro para modales anidados.
 * - Comodidad móvil (`max-h-[90dvh]`, padding adaptable y sin desborde horizontal).
 */
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = "lg",
  preventClose = false,
  children,
  className,
}: ModalProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;

    openModalCount += 1;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !preventClose) {
        event.stopPropagation();
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      openModalCount = Math.max(0, openModalCount - 1);
      if (openModalCount === 0) {
        document.body.style.overflow = prevOverflow || "";
      }
    };
  }, [open, onClose, preventClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4"
    >
      <div
        onClick={() => {
          if (!preventClose) onClose();
        }}
        aria-hidden="true"
        className="fixed inset-0 bg-black/55 backdrop-blur-[3px] transition-opacity"
      />

      <div
        className={cn(
          "animate-gest-fade-up relative z-10 flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.28)] sm:max-h-[90dvh] sm:rounded-3xl dark:shadow-[0_28px_72px_-16px_rgba(0,0,0,0.65)]",
          MAX_WIDTH_MAP[maxWidth],
          className
        )}
      >
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="truncate text-base font-semibold tracking-tight text-[var(--text-primary)]"
            >
              {title}
            </h2>
            {subtitle ? (
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                {subtitle}
              </p>
            ) : null}
          </div>

          <button
            type="button"
            disabled={preventClose}
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] transition-all duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.96] disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto px-5 py-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:px-6 sm:pb-6">
          {children}
        </div>
      </div>
    </div>
  );
}
