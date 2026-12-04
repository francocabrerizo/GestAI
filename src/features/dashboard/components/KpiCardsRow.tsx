import Link from "next/link";
import { ArrowUpRight, Building2, CheckCircle2, Wallet } from "lucide-react";
import { formatCompactMoney } from "@/shared/lib/format";
import { Badge, CollectionGauge, InsetTile, SurfaceCard } from "@/shared/ui";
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

  const paidRatioPercent =
    metrics.rentedPropertiesCount > 0
      ? Math.min(
          100,
          Math.round(
            (metrics.paidPropertiesCount / metrics.rentedPropertiesCount) * 100
          )
        )
      : 0;

  return (
    <section
      aria-label="Indicadores clave de alquileres"
      className="grid gap-5 lg:grid-cols-12"
    >
      {/* Left 7 cols: Master card with 2 recessed InsetTiles */}
      <SurfaceCard className="flex flex-col justify-between lg:col-span-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
              Resumen de alquileres
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Estado de contratos y cobranzas · {metrics.periodMonthLabel}
            </p>
          </div>

          <Link
            href="/leases"
            prefetch
            className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-inset)] px-3 py-1 text-[11px] font-medium text-[var(--text-secondary)] ring-1 ring-inset ring-[var(--border-subtle)] transition-all duration-150 hover:bg-[var(--bg-hover)] hover:text-emerald-600 active:scale-[0.97] dark:hover:text-emerald-400"
          >
            <span>Ver alquileres</span>
            <ArrowUpRight className="h-3 w-3" />
          </Link>
        </div>

        <div className="mt-5 grid gap-3.5 sm:grid-cols-2">
          {/* KPI 1: Propiedades alquiladas */}
          <InsetTile interactive padding="lg" className="flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:bg-emerald-400/12 dark:text-emerald-400">
                <Building2 className="h-4 w-4" />
              </div>
              <Badge variant="emerald" dot>
                Activas
              </Badge>
            </div>

            <div className="mt-5">
              <p className="font-mono text-3xl font-semibold tracking-tight text-[var(--text-primary)] tabular-nums">
                {metrics.rentedPropertiesCount}
              </p>
              <p className="mt-1 text-xs font-medium text-[var(--text-primary)]">
                Propiedades alquiladas
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                Total con inquilino vigente
              </p>
            </div>

            <div className="mt-4 flex items-center gap-2.5">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-track)]">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-300 dark:bg-emerald-400"
                  style={{
                    width: metrics.rentedPropertiesCount > 0 ? "100%" : "0%",
                  }}
                />
              </div>
              <span className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 tabular-nums dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300">
                {metrics.rentedPropertiesCount > 0 ? "En curso" : "0"}
              </span>
            </div>
          </InsetTile>

          {/* KPI 2: Propiedades que pagaron */}
          <InsetTile interactive padding="lg" className="flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:bg-emerald-400/12 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4" />
              </div>
              <span className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-700 tabular-nums dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300">
                {paidRatioPercent}%
              </span>
            </div>

            <div className="mt-5">
              <p className="font-mono text-3xl font-semibold tracking-tight text-[var(--text-primary)] tabular-nums">
                {metrics.paidPropertiesCount}{" "}
                <span className="text-base font-normal text-[var(--text-muted)]">
                  de {metrics.rentedPropertiesCount}
                </span>
              </p>
              <p className="mt-1 text-xs font-medium text-[var(--text-primary)]">
                Propiedades que pagaron
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                Cuota mensual recibida
              </p>
            </div>

            <div className="mt-4 flex items-center gap-2.5">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-track)]">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-300 dark:bg-emerald-400"
                  style={{ width: `${paidRatioPercent}%` }}
                />
              </div>
              <span className="font-mono text-[10px] font-medium text-[var(--text-secondary)] tabular-nums">
                {metrics.paidPropertiesCount}/{metrics.rentedPropertiesCount}
              </span>
            </div>
          </InsetTile>
        </div>
      </SurfaceCard>

      {/* Right 5 cols: Hero Gauge Card — Dinero ingresado vs. objetivo */}
      <SurfaceCard className="flex flex-col justify-between lg:col-span-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
              Dinero ingresado
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Recaudado vs. objetivo mensual ({metrics.currency})
            </p>
          </div>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:bg-emerald-400/12 dark:text-emerald-400">
            <Wallet className="h-4 w-4" />
          </div>
        </div>

        <div className="mt-3">
          <p className="break-words font-mono text-2xl font-bold tracking-tight text-emerald-600 tabular-nums sm:text-[26px] dark:text-emerald-400">
            {collectedLabel}
          </p>
          <p className="mt-0.5 font-mono text-xs text-[var(--text-secondary)] tabular-nums">
            de {expectedLabel} objetivo del mes
          </p>
          {metrics.secondaryCurrency ? (
            <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-inset)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)] tabular-nums ring-1 ring-inset ring-[var(--border-subtle)]">
              <span>{metrics.secondaryCurrency}:</span>
              <span className="font-semibold text-[var(--text-primary)]">
                {formatCompactMoney(
                  metrics.secondaryCollectedAmount ?? 0,
                  metrics.secondaryCurrency
                )}
              </span>
              <span className="text-[var(--text-muted)]">
                /{" "}
                {formatCompactMoney(
                  metrics.secondaryExpectedAmount ?? 0,
                  metrics.secondaryCurrency
                )}
              </span>
            </p>
          ) : null}
        </div>

        <div className="mt-4 pt-1">
          <CollectionGauge
            percent={metrics.collectionProgressPercent}
            label="recaudado"
          />
        </div>
      </SurfaceCard>
    </section>
  );
}
