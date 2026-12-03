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
      title={isDark ? "Modo claro" : "Modo oscuro"}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-full border text-xs font-medium transition-colors",
        "border-zinc-200/80 bg-white text-zinc-700 hover:bg-zinc-100/80 hover:text-zinc-950",
        "dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-300 dark:hover:bg-white/[0.06] dark:hover:text-zinc-100",
        compact ? "h-8 w-8 p-0" : "h-8 px-3",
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
