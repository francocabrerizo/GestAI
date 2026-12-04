"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CornerDownLeft,
  Moon,
  PanelLeft,
  Search,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { cn } from "@/shared/lib/cn";

export interface CommandPaletteNavItem {
  label: string;
  href: string;
  description: string;
  badge?: number;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  navItems: readonly CommandPaletteNavItem[];
  canUseAi: boolean;
  isDark: boolean;
  sidebarCollapsed: boolean;
  onOpenAi: () => void;
  onToggleTheme: () => void;
  onToggleSidebar: () => void;
}

interface PaletteEntry {
  id: string;
  group: "Secciones" | "Acciones rápidas";
  label: string;
  description: string;
  badge?: number;
  kind: "nav" | "ai" | "theme" | "sidebar";
  onSelect: () => void;
}

/**
 * Buscador y paleta de comandos rápida (Ctrl+K / Cmd+K / "/").
 * 100% client-side sobre secciones ya filtradas por RBAC (cero consultas extra).
 */
export function CommandPalette({
  open,
  onClose,
  navItems,
  canUseAi,
  isDark,
  sidebarCollapsed,
  onOpenAi,
  onToggleTheme,
  onToggleSidebar,
}: CommandPaletteProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const allEntries = useMemo<PaletteEntry[]>(() => {
    const sections: PaletteEntry[] = navItems.map((item) => ({
      id: `nav:${item.href}`,
      group: "Secciones",
      label: item.label,
      description: item.description,
      badge: item.badge,
      kind: "nav",
      onSelect: () => {
        onClose();
        router.push(item.href);
      },
    }));

    const quick: PaletteEntry[] = [];
    if (canUseAi) {
      quick.push({
        id: "action:ai",
        group: "Acciones rápidas",
        label: "Abrir copiloto Gest AI",
        description: "Consultar datos reales o proponer acciones en cualquier pantalla",
        kind: "ai",
        onSelect: () => {
          onClose();
          onOpenAi();
        },
      });
    }
    quick.push({
      id: "action:theme",
      group: "Acciones rápidas",
      label: isDark ? "Cambiar a Modo Claro" : "Cambiar a Modo Oscuro",
      description: "Alternar apariencia visual de Gest",
      kind: "theme",
      onSelect: () => {
        onToggleTheme();
        onClose();
      },
    });
    quick.push({
      id: "action:sidebar",
      group: "Acciones rápidas",
      label: sidebarCollapsed
        ? "Expandir barra lateral"
        : "Contraer barra lateral a rail compacto",
      description: "Ajusta el ancho de navegación en escritorio",
      kind: "sidebar",
      onSelect: () => {
        onToggleSidebar();
        onClose();
      },
    });

    return [...sections, ...quick];
  }, [
    navItems,
    canUseAi,
    isDark,
    sidebarCollapsed,
    onClose,
    onOpenAi,
    onToggleTheme,
    onToggleSidebar,
    router,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allEntries;
    return allEntries.filter(
      (entry) =>
        entry.label.toLowerCase().includes(q) ||
        entry.description.toLowerCase().includes(q)
    );
  }, [allEntries, query]);

  const clampedIndex =
    filtered.length === 0 ? 0 : Math.min(activeIndex, filtered.length - 1);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const raf = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = prevOverflow || "";
    };
  }, [open, onClose]);

  if (!open) return null;

  function handleInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (filtered.length > 0) {
        setActiveIndex((prev) => (prev + 1) % filtered.length);
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (filtered.length > 0) {
        setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      filtered[clampedIndex]?.onSelect();
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Buscador rápido de Gest"
      className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[12vh]"
    >
      <div
        onClick={onClose}
        aria-hidden="true"
        className="fixed inset-0 bg-black/60 backdrop-blur-[3px]"
      />

      <div className="animate-gest-fade-up relative z-10 w-full max-w-lg overflow-hidden rounded-3xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[0_28px_72px_-16px_rgba(0,0,0,0.45)]">
        {/* Search header */}
        <div className="flex items-center gap-3 border-b border-[var(--border-subtle)] px-4 py-3.5">
          <Search className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleInputKeyDown}
            placeholder="Ir a sección o ejecutar acción rápida..."
            className="h-8 flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar buscador"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Results */}
        <div className="max-h-[55vh] overflow-y-auto p-2.5">
          {filtered.length === 0 ? (
            <p className="py-10 text-center text-xs text-[var(--text-secondary)]">
              Sin coincidencias para &ldquo;{query}&rdquo;.
            </p>
          ) : (
            <ul className="space-y-1">
              {filtered.map((entry, idx) => {
                const isActive = idx === clampedIndex;
                return (
                  <li key={entry.id}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={entry.onSelect}
                      className={cn(
                        "flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-left transition-colors duration-150",
                        isActive
                          ? "bg-emerald-500/12 text-[var(--text-primary)] dark:bg-emerald-400/12"
                          : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={cn(
                            "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl",
                            isActive
                              ? "bg-emerald-500 text-zinc-950 dark:bg-emerald-400"
                              : "bg-[var(--bg-inset)] text-[var(--text-secondary)]"
                          )}
                        >
                          {entry.kind === "ai" ? (
                            <Sparkles className="h-3.5 w-3.5" />
                          ) : entry.kind === "theme" ? (
                            isDark ? (
                              <Sun className="h-3.5 w-3.5" />
                            ) : (
                              <Moon className="h-3.5 w-3.5" />
                            )
                          ) : entry.kind === "sidebar" ? (
                            <PanelLeft className="h-3.5 w-3.5" />
                          ) : (
                            <ArrowRight className="h-3.5 w-3.5" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                              {entry.label}
                            </span>
                            {entry.badge && entry.badge > 0 ? (
                              <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                {entry.badge}
                              </span>
                            ) : null}
                          </div>
                          <p className="truncate text-[11px] text-[var(--text-muted)]">
                            {entry.description}
                          </p>
                        </div>
                      </div>

                      {isActive ? (
                        <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Footer hints */}
        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 py-2 text-[10px] text-[var(--text-muted)]">
          <div className="flex items-center gap-3">
            <span>↑↓ navegar</span>
            <span>↵ abrir</span>
            <span>Esc cerrar</span>
          </div>
          <span className="font-mono">Ctrl K</span>
        </div>
      </div>
    </div>
  );
}
