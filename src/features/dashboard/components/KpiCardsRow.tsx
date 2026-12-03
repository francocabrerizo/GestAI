import { Building2, CheckCircle2, Wallet } from "lucide-react";
import { formatCompactMoney } from "@/shared/lib/format";
import type { DashboardMetrics } from "../domain";

interface KpiCardsRowProps {
  metrics: DashboardMetrics;
}

export function KpiCardsRow({ metrics }: KpiCardsRowProps) {
  const collectedLabel = formatCompactMoney(
    metrics.collectedAmount,
    metrics.currency
  );
  const expectedLabel = formatCompactMoney(
    metrics.expectedMonthlyAmount,
    metrics.currency
  );

  return (
    <section
      aria-label="Indicadores clave de alquileres"
      className="grid gap-4 md:grid-cols-3"
    >
      {/* KPI 1: Propiedades alquiladas */}
      <article className="rounded-3xl border border-zinc-200/70 bg-white p-5 transition-colors hover:border-zinc-300/90 dark:border-white/[0.06] dark:bg-[#111313] dark:hover:border-white/[0.11]">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Propiedades alquiladas
          </span>
          <div className="flex h-8 w-8 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:bg-emerald-400/10 dark:text-emerald-400">
            <Building2 className="h-4 w-4" />
          </div>
        </div>
        <p className="mt-4 text-3xl font-semibold tracking-tight text-zinc-950 tabular-nums dark:text-zinc-50">
          {metrics.rentedPropertiesCount}
        </p>
        <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
          Total con inquilino activo
        </p>
      </article>

      {/* KPI 2: Propiedades que pagaron */}
      <article className="rounded-3xl border border-zinc-200/70 bg-white p-5 transition-colors hover:border-zinc-300/90 dark:border-white/[0.06] dark:bg-[#111313] dark:hover:border-white/[0.11]">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Propiedades que pagaron
          </span>
          <div className="flex h-8 w-8 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:bg-emerald-400/10 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" />
          </div>
        </div>
        <p className="mt-4 text-3xl font-semibold tracking-tight text-zinc-950 tabular-nums dark:text-zinc-50">
          {metrics.paidPropertiesCount}{" "}
          <span className="text-base font-normal text-zinc-400 dark:text-zinc-500">
            de {metrics.rentedPropertiesCount}
          </span>
        </p>
        <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
          Cuota mensual recibida vs total alquiladas
        </p>
      </article>

      {/* KPI 3: Dinero ingresado */}
      <article className="rounded-3xl border border-zinc-200/70 bg-white p-5 transition-colors hover:border-zinc-300/90 dark:border-white/[0.06] dark:bg-[#111313] dark:hover:border-white/[0.11]">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Dinero ingresado
          </span>
          <div className="flex h-8 w-8 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:bg-emerald-400/10 dark:text-emerald-400">
            <Wallet className="h-4 w-4" />
          </div>
        </div>

        <div className="mt-4 flex items-baseline justify-between gap-2">
          <p className="text-2xl font-semibold tracking-tight text-zinc-950 tabular-nums sm:text-3xl dark:text-zinc-50">
            {collectedLabel}{" "}
            <span className="text-sm font-normal text-zinc-400 dark:text-zinc-500">
              de {expectedLabel}
            </span>
          </p>
          <span className="rounded-full bg-emerald-500/12 px-2.5 py-0.5 font-mono text-xs font-semibold text-emerald-700 tabular-nums dark:bg-emerald-400/12 dark:text-emerald-300">
            {metrics.collectionProgressPercent}%
          </span>
        </div>

        <div className="mt-3 space-y-1.5">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.06]">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-300 dark:bg-emerald-400"
              style={{ width: `${metrics.collectionProgressPercent}%` }}
            />
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Recaudado vs objetivo mensual ({metrics.currency} ·{" "}
            {metrics.periodMonthLabel})
          </p>
          {metrics.secondaryCurrency ? (
            <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
              {metrics.secondaryCurrency}:{" "}
              {formatCompactMoney(
                metrics.secondaryCollectedAmount ?? 0,
                metrics.secondaryCurrency
              )}{" "}
              de{" "}
              {formatCompactMoney(
                metrics.secondaryExpectedAmount ?? 0,
                metrics.secondaryCurrency
              )}
            </p>
          ) : null}
        </div>
      </article>
    </section>
  );
}
