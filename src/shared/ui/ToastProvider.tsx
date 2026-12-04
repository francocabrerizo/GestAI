"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/shared/lib/cn";

type ToastVariant = "success" | "error" | "info";

interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
}

interface ToastApi {
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
  dismiss: (id: string) => void;
}

const NOOP_TOAST: ToastApi = {
  success: () => {},
  error: () => {},
  info: () => {},
  dismiss: () => {},
};

const ToastContext = createContext<ToastApi>(NOOP_TOAST);

let toastSeq = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const push = useCallback(
    (variant: ToastVariant, title: string, description?: string) => {
      toastSeq += 1;
      const id = `gest-toast-${toastSeq}`;

      setToasts((prev) => {
        const trimmed = prev.slice(-2);
        return [...trimmed, { id, variant, title, description }];
      });

      const duration = variant === "error" ? 5200 : 3400;
      const timer = window.setTimeout(() => {
        dismiss(id);
      }, duration);
      timersRef.current.set(id, timer);
    },
    [dismiss]
  );

  const api = useMemo<ToastApi>(
    () => ({
      success: (title, description) => push("success", title, description),
      error: (title, description) => push("error", title, description),
      info: (title, description) => push("info", title, description),
      dismiss,
    }),
    [push, dismiss]
  );

  return (
    <ToastContext value={api}>
      {children}

      {/* Pila discreta: esquina inferior derecha en desktop, sobre barra móvil en <lg */}
      {toasts.length > 0 ? (
        <div
          aria-live="polite"
          aria-label="Notificaciones del sistema"
          className="pointer-events-none fixed inset-x-4 bottom-20 z-[60] flex flex-col items-end gap-2 lg:inset-x-auto lg:bottom-5 lg:right-5 lg:w-[340px]"
        >
          {toasts.map((item) => {
            const Icon =
              item.variant === "success"
                ? CheckCircle2
                : item.variant === "error"
                  ? AlertCircle
                  : Info;

            return (
              <div
                key={item.id}
                role={item.variant === "error" ? "alert" : "status"}
                className={cn(
                  "animate-gest-toast pointer-events-auto flex w-full items-start gap-2.5 rounded-2xl border px-3.5 py-3 shadow-[0_18px_40px_-14px_rgba(0,0,0,0.35)] backdrop-blur-md",
                  "bg-[var(--bg-elevated)] text-[var(--text-primary)]",
                  item.variant === "success" &&
                    "border-emerald-500/30 dark:border-emerald-400/25",
                  item.variant === "error" &&
                    "border-red-500/30 dark:border-red-400/30",
                  item.variant === "info" && "border-[var(--border-strong)]"
                )}
              >
                <Icon
                  className={cn(
                    "mt-0.5 h-4 w-4 shrink-0",
                    item.variant === "success" &&
                      "text-emerald-600 dark:text-emerald-400",
                    item.variant === "error" &&
                      "text-red-600 dark:text-red-400",
                    item.variant === "info" &&
                      "text-[var(--text-secondary)]"
                  )}
                />
                <div className="min-w-0 flex-1">
                  <p className="break-words text-xs font-semibold leading-snug text-[var(--text-primary)]">
                    {item.title}
                  </p>
                  {item.description ? (
                    <p className="mt-0.5 break-words text-[11px] leading-snug text-[var(--text-secondary)]">
                      {item.description}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(item.id)}
                  aria-label="Cerrar aviso"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      ) : null}
    </ToastContext>
  );
}

export function useToast(): ToastApi {
  return useContext(ToastContext);
}
