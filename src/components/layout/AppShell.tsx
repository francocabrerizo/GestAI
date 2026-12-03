"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  Calendar,
  FileKey2,
  Kanban,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Receipt,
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
import { CRM_NAV_ITEMS, type NavIconKey } from "./navigation";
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

export function AppShell({ auth, initialProposals, children }: AppShellProps) {
  const pathname = usePathname() || "/";
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [copilotPrefill, setCopilotPrefill] = useState<string | null>(null);

  useEffect(() => {
    function handleOpenCopilot(event: Event) {
      const custom = event as CustomEvent<OpenCopilotEventDetail>;
      if (custom.detail?.prompt) {
        setCopilotPrefill(custom.detail.prompt);
      }
      setCopilotOpen(true);
    }

    window.addEventListener(OPEN_COPILOT_EVENT, handleOpenCopilot);
    return () =>
      window.removeEventListener(OPEN_COPILOT_EVENT, handleOpenCopilot);
  }, []);

  const visibleNavItems = CRM_NAV_ITEMS.filter((item) =>
    hasAnyPermission(auth, item.anyPermissions ?? [item.permission])
  );
  const canUseAi = hasPermission(auth, PERMISSIONS.AI_USE);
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

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* Brand + Organization */}
      <div className="flex items-center justify-between px-4 py-5">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-2xl bg-emerald-500/15 ring-1 ring-emerald-500/30 dark:bg-emerald-400/10 dark:ring-emerald-400/25">
            <Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="min-w-0">
            <span className="block text-sm font-semibold tracking-tight text-zinc-950 dark:text-zinc-100">
              GestAI
            </span>
            <span className="block max-w-[155px] truncate text-[11px] text-zinc-500 dark:text-zinc-400">
              {auth.organization.name}
            </span>
          </div>
        </Link>

        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Cerrar menú"
          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 lg:hidden dark:text-zinc-400 dark:hover:bg-white/[0.06]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Navigation (10 modules filtered by RBAC permissions) */}
      <nav
        aria-label="Navegación principal"
        className="flex-1 space-y-1 overflow-y-auto px-3 py-1"
      >
        {visibleNavItems.map((item) => {
          const Icon = ICON_MAP[item.icon];
          const isActive =
            item.href === "/"
              ? pathname === "/"
              : pathname === item.href || pathname.startsWith(`${item.href}/`);

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileNavOpen(false)}
              className={cn(
                "group flex items-center gap-3 rounded-2xl px-3 py-2 text-[13px] font-medium transition-colors",
                isActive
                  ? "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300"
                  : "text-zinc-600 hover:bg-zinc-100/90 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[0.04] dark:hover:text-zinc-100"
              )}
            >
              <Icon
                className={cn(
                  "h-4 w-4 shrink-0 transition-colors",
                  isActive
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-zinc-400 group-hover:text-zinc-700 dark:text-zinc-500 dark:group-hover:text-zinc-300"
                )}
              />
              <span className="truncate">{item.label}</span>
              {item.href === "/ai" && pendingProposalsCount > 0 ? (
                <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-500/20 px-1.5 font-mono text-[10px] font-semibold text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300">
                  {pendingProposalsCount}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      {/* Footer: User card + Theme toggle + Logout */}
      <div className="border-t border-zinc-200/70 p-3 dark:border-white/[0.06]">
        <div className="mb-3 flex items-center gap-2.5 rounded-2xl border border-zinc-200/70 bg-[#F7F9F8] p-2.5 dark:border-white/[0.06] dark:bg-[#090A0A]">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-xs font-semibold text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300">
            {userInitials || "GA"}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-zinc-950 dark:text-zinc-100">
              {auth.user.fullName}
            </p>
            <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
              {auth.role.name} · {auth.organization.defaultRegion}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <ThemeToggle className="flex-1" />
          <form action={logoutAction}>
            <button
              type="submit"
              title="Cerrar sesión"
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-full border border-zinc-200/80 bg-white px-3 text-xs font-medium text-zinc-600 transition-colors hover:border-red-500/30 hover:bg-red-500/5 hover:text-red-600 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-400 dark:hover:border-red-400/30 dark:hover:bg-red-500/10 dark:hover:text-red-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Salir</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F7F9F8] text-zinc-950 dark:bg-[#090A0A] dark:text-zinc-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-zinc-200/70 bg-white lg:block dark:border-white/[0.06] dark:bg-[#111313]">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
            className="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
          />
          <aside className="relative z-10 w-64 max-w-[82vw] border-r border-zinc-200/70 bg-white dark:border-white/[0.06] dark:bg-[#111313]">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-zinc-200/70 bg-[#F7F9F8]/85 px-4 backdrop-blur-md sm:px-6 lg:px-8 dark:border-white/[0.06] dark:bg-[#090A0A]/85">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Abrir navegación"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200/80 bg-white text-zinc-700 lg:hidden dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-300"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-2 text-xs">
              <span className="font-medium text-zinc-500 dark:text-zinc-400">
                {auth.organization.name}
              </span>
              <span className="text-zinc-300 dark:text-zinc-700">/</span>
              <span className="font-medium text-zinc-900 dark:text-zinc-100">
                {activeNav?.label ?? "Dashboard"}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden rounded-full border border-zinc-200/70 bg-white px-2.5 py-1 font-mono text-[11px] text-zinc-600 sm:inline-flex dark:border-white/[0.06] dark:bg-[#111313] dark:text-zinc-400">
              {auth.organization.defaultRegion} · {auth.organization.defaultCurrency}
            </span>

            <PwaPushController />

            {canUseAi ? (
              <button
                type="button"
                onClick={() => setCopilotOpen(true)}
                className="inline-flex h-8 items-center gap-2 rounded-full bg-emerald-500 px-3.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Gest AI</span>
                {pendingProposalsCount > 0 ? (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-zinc-950/15 px-1 font-mono text-[10px] font-bold text-zinc-950">
                    {pendingProposalsCount}
                  </span>
                ) : null}
              </button>
            ) : null}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 pb-24 pt-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>

      {/* PWA Mobile Bottom Navigation (BRIEF.md: Dashboard, Chat, Propiedades, Calendario) */}
      <nav
        aria-label="Navegación móvil prioritaria"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200/80 bg-white/95 backdrop-blur-md lg:hidden dark:border-white/[0.08] dark:bg-[#111313]/95"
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
                  className={cn(
                    "flex flex-col items-center justify-center gap-1 rounded-2xl px-3 py-1.5 text-[10px] font-medium transition-colors",
                    isActive
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-zinc-500 dark:text-zinc-400"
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

      {/* Retractable AI Copilot Drawer available on every CRM screen */}
      <AiCopilotDrawer
        open={copilotOpen}
        onClose={() => {
          setCopilotOpen(false);
          setCopilotPrefill(null);
        }}
        prefillPrompt={copilotPrefill}
        onConsumePrefill={() => setCopilotPrefill(null)}
        initialProposals={initialProposals}
        organizationName={auth.organization.name}
        canUseAi={canUseAi}
      />
    </div>
  );
}
