import { Lock } from "lucide-react";
import { hasPermission, PERMISSIONS } from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import {
  formatLongDateInTimezone,
  getOrgTodayIsoDate,
} from "@/shared/lib/dates";
import {
  getDashboardMetrics,
  getDashboardReferenceCatalog,
  listPendingTasks,
  listTodayDailyScheduleItems,
} from "../repository";
import { DailySchedulePanel } from "./DailySchedulePanel";
import { KpiCardsRow } from "./KpiCardsRow";
import { PendingTasksPanel } from "./PendingTasksPanel";

export async function DashboardView() {
  const auth = await getAuthContext();

  if (!hasPermission(auth, PERMISSIONS.DASHBOARD_READ)) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-zinc-200/70 bg-white p-8 text-center dark:border-white/[0.06] dark:bg-[#111313]">
        <Lock className="mx-auto h-6 w-6 text-zinc-400" />
        <h1 className="mt-3 text-base font-semibold text-zinc-950 dark:text-zinc-100">
          Acceso restringido al Dashboard
        </h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Tu rol ({auth.role.name}) no posee el permiso{" "}
          <code className="font-mono text-xs">dashboard:read</code>. Utiliza las
          secciones habilitadas en la barra lateral.
        </p>
      </div>
    );
  }

  const now = new Date();
  const todayIso = getOrgTodayIsoDate(auth.organization.timezone, now);
  const todayLabel = formatLongDateInTimezone(auth.organization.timezone, now);

  const [metrics, pendingTasks, dailyScheduleItems, catalog] =
    await Promise.all([
      getDashboardMetrics(
        auth.organization.id,
        auth.organization.defaultCurrency,
        auth.organization.timezone
      ),
      listPendingTasks(auth.organization.id),
      listTodayDailyScheduleItems(auth.organization.id, todayIso),
      getDashboardReferenceCatalog(auth.organization.id),
    ]);

  return (
    <div className="space-y-6">
      {/* Greeting Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
            {todayLabel}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-950 sm:text-3xl dark:text-zinc-50">
            Hola, {auth.user.fullName}
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Resumen operativo de{" "}
            <span className="font-medium text-zinc-700 dark:text-zinc-300">
              {auth.organization.name}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400" />
            Conectado a PostgreSQL
          </span>
        </div>
      </header>

      {/* 3 KPI Cards */}
      <KpiCardsRow metrics={metrics} />

      {/* Main Split: Pending Tasks (left) + Daily Schedule (right) */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <PendingTasksPanel initialTasks={pendingTasks} catalog={catalog} />
        </div>
        <div className="lg:col-span-5">
          <DailySchedulePanel
            initialItems={dailyScheduleItems}
            todayLabel={todayLabel}
            catalog={catalog}
          />
        </div>
      </div>
    </div>
  );
}
