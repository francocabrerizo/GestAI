"use client";

import { Moon, Sun } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { useTheme } from "./ThemeProvider";

interface ThemeToggleProps {
  compact?: boolean;
  className?: string;
}

export function ThemeToggle({ compact = false, className }: ThemeToggleProps) {
  const { theme, mounted, toggleTheme } = useTheme();
  const isDark = mounted ? theme === "dark" : true;

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
      title={isDark ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
      className={cn(
        "inline-flex items-center justify-center gap-2 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-secondary)] transition-all duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.95]",
        compact ? "h-8 w-8 rounded-xl p-0" : "h-8 rounded-full px-3",
        className
      )}
    >
      {isDark ? (
        <>
          <Sun className="h-3.5 w-3.5 text-emerald-400" />
          {!compact && <span>Claro</span>}
        </>
      ) : (
        <>
          <Moon className="h-3.5 w-3.5 text-emerald-600" />
          {!compact && <span>Oscuro</span>}
        </>
      )}
    </button>
  );
}
