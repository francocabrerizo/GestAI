import { Lock } from "lucide-react";
import { hasPermission, PERMISSIONS } from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import {
  formatLongDateInTimezone,
  getOrgTodayIsoDate,
} from "@/shared/lib/dates";
import { Badge, PageHeader, SurfaceCard } from "@/shared/ui";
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
      <SurfaceCard className="mx-auto max-w-xl text-center">
        <Lock className="mx-auto h-6 w-6 text-[var(--text-muted)]" />
        <h1 className="mt-3 text-base font-semibold text-[var(--text-primary)]">
          Acceso restringido al Dashboard
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Tu rol ({auth.role.name}) no posee el permiso{" "}
          <code className="font-mono text-xs">dashboard:read</code>. Utiliza las
          secciones habilitadas en la barra lateral.
        </p>
      </SurfaceCard>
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
      {/* Greeting Header (limpio, sin copy técnico de prototipo) */}
      <PageHeader
        kicker={todayLabel}
        title={`Hola, ${auth.user.fullName}`}
        subtitle={
          <>
            Resumen operativo de{" "}
            <span className="font-medium text-[var(--text-primary)]">
              {auth.organization.name}
            </span>
          </>
        }
        actions={
          <Badge variant="neutral" mono>
            {metrics.periodMonthLabel} · {auth.organization.defaultCurrency}
          </Badge>
        }
      />

      {/* 3 Real KPIs in symmetric 7 + 5 elevated tonal architecture + Semicircular Gauge */}
      <KpiCardsRow metrics={metrics} />

      {/* Main Split: Pending Tasks (7 cols) + Daily Schedule (5 cols) */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <PendingTasksPanel
            initialTasks={pendingTasks}
            catalog={catalog}
            organizationId={auth.organization.id}
            currentUserId={auth.user.id}
          />
        </div>
        <div className="lg:col-span-5">
          <DailySchedulePanel
            initialItems={dailyScheduleItems}
            todayLabel={todayLabel}
            todayIso={todayIso}
            organizationId={auth.organization.id}
            currentUserId={auth.user.id}
            catalog={catalog}
          />
        </div>
      </div>
    </div>
  );
}
