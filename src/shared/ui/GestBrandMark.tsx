import { cn } from "@/shared/lib/cn";

interface GestBrandMarkProps {
  className?: string;
  size?: "sm" | "md";
}

/**
 * Monograma arquitectónico oficial del software Gest.
 * Reserva el ícono Sparkles exclusivamente para funciones de Gest AI.
 */
export function GestBrandMark({
  className,
  size = "sm",
}: GestBrandMarkProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center rounded-xl bg-emerald-500/14 ring-1 ring-emerald-500/30 dark:bg-emerald-400/12 dark:ring-emerald-400/25",
        size === "sm" ? "h-8 w-8" : "h-9 w-9",
        className
      )}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={cn(
          "text-emerald-600 dark:text-emerald-400",
          size === "sm" ? "h-4 w-4" : "h-[18px] w-[18px]"
        )}
      >
        <path
          d="M4.5 10.5L12 4.75L19.5 10.5V18.25C19.5 18.8023 19.0523 19.25 18.5 19.25H5.5C4.94772 19.25 4.5 18.8023 4.5 18.25V10.5Z"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        <path
          d="M9.5 19.25V14H14.5V19.25"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="9.5" r="1.25" fill="currentColor" />
      </svg>
    </div>
  );
}
