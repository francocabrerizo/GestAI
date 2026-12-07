"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  Calendar,
  ChevronsUpDown,
  FileKey2,
  Kanban,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Search,
  Sparkles,
  Users,
  UserSquare2,
  Wrench,
  X,
} from "lucide-react";
import { AiCopilotDrawer } from "@/features/ai-copilot/components/AiCopilotDrawer";
import { logoutAction } from "@/features/iam/actions";
import { PwaPushController } from "@/features/notifications/components/PwaPushController";
import {
  hasAnyPermission,
  hasPermission,
  PERMISSIONS,
} from "@/shared/auth/permissions";
import type { AuthContext } from "@/shared/auth/session";
import type { AiActionProposalRow } from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import {
  OPEN_COPILOT_EVENT,
  type OpenCopilotEventDetail,
} from "@/shared/lib/copilot-events";
import {
  CommandPalette,
  FormSubmitButton,
  GestBrandMark,
  ToastProvider,
  Tooltip,
} from "@/shared/ui";
import { CRM_NAV_ITEMS, type NavIconKey } from "./navigation";
import { useTheme } from "./ThemeProvider";
import { ThemeToggle } from "./ThemeToggle";

interface AppShellProps {
  auth: AuthContext;
  initialProposals: AiActionProposalRow[];
  children: ReactNode;
}

const ICON_MAP: Record<NavIconKey, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  properties: Building2,
  contacts: UserSquare2,
  team: Users,
  pipeline: Kanban,
  chat: MessageSquare,
  leases: FileKey2,
  maintenance: Wrench,
  billing: Receipt,
  calendar: Calendar,
  ai: Sparkles,
};

const SIDEBAR_STORAGE_KEY = "gest-sidebar-collapsed";
const SIDEBAR_EVENT = "gest-sidebar-collapse-change";

function subscribeToSidebar(callback: () => void): () => void {
  window.addEventListener(SIDEBAR_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(SIDEBAR_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

function getClientSidebarSnapshot(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function getServerSidebarSnapshot(): boolean {
  return false;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

function AppShellInner({ auth, initialProposals, children }: AppShellProps) {
  const pathname = usePathname() || "/";
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";

  const sidebarCollapsed = useSyncExternalStore(
    subscribeToSidebar,
    getClientSidebarSnapshot,
    getServerSidebarSnapshot
  );

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [copilotDraft, setCopilotDraft] = useState("");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  const toggleSidebarCollapsed = useCallback(() => {
    const next = !getClientSidebarSnapshot();
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
    } catch {
      // Ignore storage errors
    }
    window.dispatchEvent(new Event(SIDEBAR_EVENT));
  }, []);

  // Listen for contextual "Gest AI" opens from any screen
  useEffect(() => {
    function handleOpenCopilot(event: Event) {
      const custom = event as CustomEvent<OpenCopilotEventDetail>;
      if (custom.detail?.prompt) {
        setCopilotDraft(custom.detail.prompt);
      }
      setCopilotOpen(true);
    }

    window.addEventListener(OPEN_COPILOT_EVENT, handleOpenCopilot);
    return () =>
      window.removeEventListener(OPEN_COPILOT_EVENT, handleOpenCopilot);
  }, []);

  // Global keyboard shortcuts: Ctrl+K / Cmd+K or "/" opens CommandPalette
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }

      if (
        event.key === "/" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !isEditableElement(event.target)
      ) {
        event.preventDefault();
        setPaletteOpen(true);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Close profile menu on outside click or Escape
  useEffect(() => {
    if (!profileMenuOpen) return;
    function handlePointerDown(event: MouseEvent) {
      if (
        profileRef.current &&
        !profileRef.current.contains(event.target as Node)
      ) {
        setProfileMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setProfileMenuOpen(false);
      }
    }
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [profileMenuOpen]);

  // Mobile drawer Escape + body scroll lock
  useEffect(() => {
    if (!mobileNavOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileNavOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = prevOverflow || "";
    };
  }, [mobileNavOpen]);

  const visibleNavItems = CRM_NAV_ITEMS.filter(
    (item) =>
      item.allowAnyActiveMember ||
      hasAnyPermission(auth, item.anyPermissions ?? [item.permission])
  );
  const canUseAi = hasPermission(auth, PERMISSIONS.AI_USE);
  const canManageTeam = hasPermission(auth, PERMISSIONS.TEAM_MANAGE);
  const pendingProposalsCount = initialProposals.filter(
    (proposal) => proposal.status === "pending"
  ).length;

  const activeNav =
    visibleNavItems.find((item) =>
      item.href === "/" ? pathname === "/" : pathname.startsWith(item.href)
    ) ?? visibleNavItems[0];

  const userInitials = auth.user.fullName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

  const paletteNavItems = visibleNavItems.map((item) => ({
    label: item.label,
    href: item.href,
    description: item.description,
    badge: item.href === "/ai" ? pendingProposalsCount : undefined,
  }));

  function renderSidebarBody(isRail: boolean, isMobileDrawer = false) {
    return (
      <div className="flex h-full flex-col">
        {/* Top Zone: Brand + Collapse + Quick Search Trigger */}
        <div
          className={cn(
            "shrink-0 pt-5 pb-3",
            isRail ? "flex flex-col items-center gap-2.5 px-2" : "px-3.5"
          )}
        >
          <div
            className={cn(
              "flex items-center",
              isRail ? "flex-col gap-2" : "justify-between gap-2 px-1"
            )}
          >
            <Link
              href="/"
              prefetch
              onClick={() => setMobileNavOpen(false)}
              className="flex min-w-0 items-center gap-2.5"
            >
              <GestBrandMark size="sm" />
              {!isRail ? (
                <div className="min-w-0">
                  <span className="block text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
                    Gest
                  </span>
                  <span className="block max-w-[138px] truncate text-[11px] text-[var(--text-muted)]">
                    {auth.organization.name}
                  </span>
                </div>
              ) : null}
            </Link>

            {isMobileDrawer ? (
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Cerrar menú"
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            ) : (
              <Tooltip
                label={isRail ? "Expandir menú" : "Contraer menú"}
                side="right"
              >
                <button
                  type="button"
                  onClick={toggleSidebarCollapsed}
                  aria-label={isRail ? "Expandir menú" : "Contraer menú"}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[var(--text-muted)] transition-all duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.95]"
                >
                  {isRail ? (
                    <PanelLeftOpen className="h-4 w-4" />
                  ) : (
                    <PanelLeftClose className="h-4 w-4" />
                  )}
                </button>
              </Tooltip>
            )}
          </div>

          {/* Discreet CommandPalette Trigger */}
          {isRail ? (
            <Tooltip label="Buscar rápido" shortcut="Ctrl K" side="right">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                aria-label="Abrir buscador rápido (Ctrl+K)"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-all duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.96]"
              >
                <Search className="h-4 w-4" />
              </button>
            </Tooltip>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMobileNavOpen(false);
                setPaletteOpen(true);
              }}
              aria-label="Abrir buscador rápido (Ctrl+K)"
              className="mt-3.5 flex h-9 w-full items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-muted)] transition-all duration-150 hover:border-[var(--border-strong)] hover:text-[var(--text-secondary)] active:scale-[0.99]"
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Buscar rápido...</span>
              </span>
              <kbd className="shrink-0 rounded-md bg-[var(--bg-inset)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                Ctrl K
              </kbd>
            </button>
          )}
        </div>

        {/* Center Zone: 11 Official Sections with Prefetch */}
        <nav
          aria-label="Navegación principal"
          className={cn(
            "flex-1 space-y-1 overflow-y-auto py-1.5",
            isRail ? "overflow-x-visible px-0" : "px-3"
          )}
        >
          {visibleNavItems.map((item) => {
            const Icon = ICON_MAP[item.icon];
            const isActive =
              item.href === "/"
                ? pathname === "/"
                : pathname === item.href ||
                  pathname.startsWith(`${item.href}/`);
            const isAiItem = item.href === "/ai";

            if (isRail) {
              return (
                <div
                  key={item.href}
                  className={cn(
                    "relative flex items-center justify-center py-0.5",
                    isAiItem &&
                      "mt-2 border-t border-[var(--border-subtle)] pt-2.5"
                  )}
                >
                  {/* Indicador vertical esmeralda 3px pegado al borde derecho del rail */}
                  {isActive ? (
                    <span
                      aria-hidden="true"
                      className="absolute right-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-l-full bg-emerald-500 dark:bg-emerald-400"
                    />
                  ) : null}

                  <Tooltip label={item.label} side="right">
                    <Link
                      href={item.href}
                      prefetch
                      aria-current={isActive ? "page" : undefined}
                      className={cn(
                        "relative flex h-10 w-10 items-center justify-center rounded-xl transition-all duration-150 active:scale-[0.95]",
                        isActive
                          ? "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/14 dark:text-emerald-400"
                          : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      )}
                    >
                      <Icon className="h-[18px] w-[18px]" />
                      {isAiItem && pendingProposalsCount > 0 ? (
                        <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-[var(--bg-canvas)] dark:bg-emerald-400" />
                      ) : null}
                    </Link>
                  </Tooltip>
                </div>
              );
            }

            return (
              <div
                key={item.href}
                className={cn(
                  isAiItem &&
                    "mt-2 border-t border-[var(--border-subtle)] pt-2"
                )}
              >
                <Link
                  href={item.href}
                  prefetch
                  onClick={() => setMobileNavOpen(false)}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "group flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] transition-all duration-150 active:scale-[0.99]",
                    isActive
                      ? "bg-emerald-600 font-semibold text-white shadow-[var(--accent-glow)] dark:bg-emerald-400 dark:text-[#090A0A]"
                      : "font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  )}
                >
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0 transition-colors duration-150",
                      isActive
                        ? "text-white dark:text-[#090A0A]"
                        : "text-[var(--text-muted)] group-hover:text-[var(--text-primary)]"
                    )}
                  />
                  <span className="truncate">{item.label}</span>
                  {isAiItem && pendingProposalsCount > 0 ? (
                    <span
                      className={cn(
                        "ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 font-mono text-[10px] font-bold tabular-nums",
                        isActive
                          ? "bg-white/20 text-white dark:bg-[#090A0A]/15 dark:text-[#090A0A]"
                          : "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300"
                      )}
                    >
                      {pendingProposalsCount}
                    </span>
                  ) : null}
                </Link>
              </div>
            );
          })}
        </nav>

        {/* Bottom Zone: Gest AI + Push Bell + Dark/Light + Compact Profile/Logout */}
        <div
          className={cn(
            "shrink-0 border-t border-[var(--border-subtle)] py-3",
            isRail ? "flex flex-col items-center gap-2 px-2" : "space-y-2.5 px-3"
          )}
        >
          {/* Gest AI Trigger */}
          {canUseAi ? (
            isRail ? (
              <Tooltip label="Abrir Gest AI" side="right">
                <button
                  type="button"
                  onClick={() => setCopilotOpen(true)}
                  aria-label="Abrir copiloto Gest AI"
                  className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/12 text-emerald-600 transition-all duration-150 hover:bg-emerald-500/20 active:scale-[0.95] dark:border-emerald-400/25 dark:bg-emerald-400/12 dark:text-emerald-400"
                >
                  <Sparkles className="h-4 w-4" />
                  {pendingProposalsCount > 0 ? (
                    <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500 px-1 font-mono text-[9px] font-bold text-[#090A0A] dark:bg-emerald-400">
                      {pendingProposalsCount}
                    </span>
                  ) : null}
                </button>
              </Tooltip>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  setCopilotOpen(true);
                }}
                className="flex h-10 w-full items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-700 transition-all duration-150 hover:bg-emerald-500/18 active:scale-[0.98] dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300 dark:hover:bg-emerald-400/16"
              >
                <span className="flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  <span>Gest AI</span>
                </span>
                {pendingProposalsCount > 0 ? (
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-600 px-1.5 font-mono text-[10px] font-bold text-white tabular-nums dark:bg-emerald-400 dark:text-[#090A0A]">
                    {pendingProposalsCount}
                  </span>
                ) : (
                  <span className="text-[10px] font-medium opacity-75">
                    Copiloto
                  </span>
                )}
              </button>
            )
          ) : null}

          {/* Utilities + Profile Menu */}
          <div
            ref={!isMobileDrawer ? profileRef : undefined}
            className={cn(
              "relative",
              isRail
                ? "flex flex-col items-center gap-2"
                : "flex items-center justify-between gap-1.5"
            )}
          >
            {isRail ? (
              <>
                <PwaPushController tooltipSide="right" />
                <Tooltip
                  label={isDark ? "Cambiar a Modo Claro" : "Cambiar a Modo Oscuro"}
                  side="right"
                >
                  <ThemeToggle compact />
                </Tooltip>
                <Tooltip label={`${auth.user.fullName} · Perfil`} side="right">
                  <button
                    type="button"
                    onClick={() => setProfileMenuOpen((prev) => !prev)}
                    aria-expanded={profileMenuOpen}
                    aria-label="Abrir menú de perfil y sesión"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500/15 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-500/25 transition-all duration-150 hover:bg-emerald-500/25 active:scale-[0.95] dark:bg-emerald-400/15 dark:text-emerald-300 dark:ring-emerald-400/25"
                  >
                    {userInitials || "G"}
                  </button>
                </Tooltip>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen((prev) => !prev)}
                  aria-expanded={profileMenuOpen}
                  aria-label="Abrir menú de perfil y sesión"
                  className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-all duration-150 hover:bg-[var(--bg-hover)] active:scale-[0.99]"
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-500/25 dark:bg-emerald-400/15 dark:text-emerald-300 dark:ring-emerald-400/25">
                    {userInitials || "G"}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {auth.user.fullName}
                    </p>
                    <p className="truncate text-[10px] text-[var(--text-muted)]">
                      {auth.role.name}
                    </p>
                  </div>
                  <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                </button>

                <div className="flex shrink-0 items-center gap-1">
                  <PwaPushController tooltipSide="top" />
                  <ThemeToggle compact />
                </div>
              </>
            )}

            {/* Compact Profile & Session Popover */}
            {profileMenuOpen ? (
              <div
                role="menu"
                className={cn(
                  "animate-gest-fade-up absolute z-50 w-56 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2 shadow-[0_20px_48px_-14px_rgba(0,0,0,0.45)]",
                  isRail
                    ? "bottom-0 left-full ml-3"
                    : "bottom-full left-0 mb-2"
                )}
              >
                <div className="border-b border-[var(--border-subtle)] px-2.5 py-2">
                  <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                    {auth.user.fullName}
                  </p>
                  <p className="truncate text-[11px] text-[var(--text-muted)]">
                    {auth.user.email}
                  </p>
                  <p className="mt-1 font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                    {auth.role.name} · {auth.organization.defaultRegion} ·{" "}
                    {auth.organization.defaultCurrency}
                  </p>
                </div>

                <div className="mt-1.5 space-y-1">
                  {canManageTeam ? (
                    <Link
                      href="/team"
                      prefetch
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setMobileNavOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    >
                      <Users className="h-3.5 w-3.5" />
                      <span>Mi equipo y permisos</span>
                    </Link>
                  ) : null}

                  <Link
                    href="/change-password"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setMobileNavOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>Cambiar contraseña</span>
                  </Link>

                  <form action={logoutAction}>
                    <FormSubmitButton
                      pendingLabel="Cerrando sesión..."
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-red-600 transition-colors hover:bg-red-500/10 dark:text-red-400"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Cerrar sesión</span>
                    </FormSubmitButton>
                  </form>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Desktop Collapsible Sidebar (NO Top Bar on lg+) */}
      <aside
        className={cn(
          "hidden shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-canvas)] transition-[width] duration-200 ease-[var(--ease-smooth)] lg:block",
          sidebarCollapsed ? "w-[72px]" : "w-[248px]"
        )}
      >
        <div className="sticky top-0 h-screen">
          {renderSidebarBody(sidebarCollapsed, false)}
        </div>
      </aside>

      {/* Mobile Sidebar Drawer (<lg) */}
      {mobileNavOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
            className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
          />
          <aside className="relative z-10 w-[264px] max-w-[84vw] border-r border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            {renderSidebarBody(false, true)}
          </aside>
        </div>
      ) : null}

      {/* Main Content Area — starts directly from top on desktop */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Minimal Mobile-Only Bar (<lg) */}
        <header className="sticky top-0 z-30 flex h-13 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/92 px-3.5 backdrop-blur-md lg:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Abrir navegación"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] active:scale-[0.96]"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="truncate text-sm font-semibold tracking-tight text-[var(--text-primary)]">
              {activeNav?.label ?? "Gest"}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Buscar rápido"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] active:scale-[0.96]"
            >
              <Search className="h-4 w-4" />
            </button>

            {canUseAi ? (
              <button
                type="button"
                onClick={() => setCopilotOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-600 px-3 text-xs font-semibold text-white transition-all active:scale-[0.97] dark:bg-emerald-400 dark:text-[#090A0A]"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>AI</span>
                {pendingProposalsCount > 0 ? (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-black/15 px-1 font-mono text-[10px] font-bold">
                    {pendingProposalsCount}
                  </span>
                ) : null}
              </button>
            ) : null}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] flex-1 overflow-x-clip px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-12 lg:pt-7">
          {children}
        </main>
      </div>

      {/* PWA Mobile Bottom Navigation (BRIEF.md: Dashboard, Chat, Propiedades, Calendario) */}
      <nav
        aria-label="Navegación móvil prioritaria"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto flex h-16 max-w-md items-center justify-around px-2">
          {visibleNavItems
            .filter((item) =>
              ["/", "/chat", "/properties", "/calendar"].includes(item.href)
            )
            .map((item) => {
              const Icon = ICON_MAP[item.icon];
              const isActive =
                item.href === "/"
                  ? pathname === "/"
                  : pathname === item.href ||
                    pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch
                  className={cn(
                    "flex flex-col items-center justify-center gap-1 rounded-2xl px-3 py-1.5 text-[10px] font-medium transition-all duration-150 active:scale-[0.95]",
                    isActive
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-[var(--text-muted)]"
                  )}
                >
                  <Icon className="h-5 w-5" />
                  <span>
                    {item.href === "/properties" ? "Propiedades" : item.label}
                  </span>
                </Link>
              );
            })}
        </div>
      </nav>

      {/* Global Command Palette (Ctrl+K / "/") */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        navItems={paletteNavItems}
        canUseAi={canUseAi}
        isDark={isDark}
        sidebarCollapsed={sidebarCollapsed}
        onOpenAi={() => setCopilotOpen(true)}
        onToggleTheme={toggleTheme}
        onToggleSidebar={toggleSidebarCollapsed}
      />

      {/* Retractable AI Copilot Drawer available on every CRM screen */}
      <AiCopilotDrawer
        open={copilotOpen}
        onClose={() => setCopilotOpen(false)}
        draftPrompt={copilotDraft}
        onDraftPromptChange={setCopilotDraft}
        initialProposals={initialProposals}
        organizationName={auth.organization.name}
        organizationTimezone={auth.organization.timezone}
        canUseAi={canUseAi}
      />
    </div>
  );
}

export function AppShell(props: AppShellProps) {
  return (
    <ToastProvider>
      <AppShellInner {...props} />
    </ToastProvider>
  );
}
