"use client";

import { AlertTriangle, Loader2 } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { Modal } from "./Modal";

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "default";
  isPending?: boolean;
  error?: string | null;
}

/**
 * Reemplaza por completo `window.confirm()` con un diálogo accesible,
 * consistente con Dark/Light Mode y protegido contra doble clic.
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  variant = "danger",
  isPending = false,
  error = null,
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      maxWidth="sm"
      preventClose={isPending}
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          {variant === "danger" ? (
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-red-500/12 text-red-600 dark:bg-red-500/15 dark:text-red-400">
              <AlertTriangle className="h-4 w-4" />
            </div>
          ) : null}
          <p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
            {description}
          </p>
        </div>

        {error ? (
          <div className="rounded-2xl border border-red-500/25 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={isPending}
            onClick={onClose}
            className="inline-flex h-9 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-inset)] px-4 text-xs font-medium text-[var(--text-primary)] transition-all duration-150 hover:bg-[var(--bg-hover)] active:scale-[0.98] disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={isPending}
            onClick={onConfirm}
            className={cn(
              "inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-all duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60",
              variant === "danger"
                ? "bg-red-600 text-white hover:bg-red-500 dark:bg-red-500 dark:text-white dark:hover:bg-red-400"
                : "bg-emerald-600 text-white hover:bg-emerald-500 dark:bg-emerald-400 dark:text-[#090A0A] dark:hover:bg-emerald-300"
            )}
          >
            {isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : null}
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
