"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  FileText,
  Loader2,
  MapPin,
  MessageCircle,
  MessageSquare,
  Percent,
  Phone,
  Star,
  User,
  Wallet,
  Wrench,
} from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { formatMoney } from "@/shared/lib/format";
import { sanitizeTelHref } from "@/shared/lib/safe-links";
import { Badge, Button, InsetTile, Modal } from "@/shared/ui";
import {
  computeDaysUntil,
  CONTRACT_STATUS_META,
  type ContractViewItem,
} from "../domain";

export type LeaseDetailTab = "summary" | "payments" | "adjustments" | "surveys";

interface LeaseDetailModalProps {
  contract: ContractViewItem | null;
  open: boolean;
  initialTab?: LeaseDetailTab;
  todayIso: string;
  currentMonthIso: string;
  canWriteLeases: boolean;
  canWriteBilling: boolean;
  isPending: boolean;
  openingPdfId: string | null;
  onClose: () => void;
  onRecordRentPaid: (contract: ContractViewItem) => void;
  onOpenSettlement: (contract: ContractViewItem) => void;
  onOpenAdjustment: (contract: ContractViewItem) => void;
  onOpenSurvey: (contract: ContractViewItem) => void;
  onOpenSettlementPdf: (entryId: string) => void;
}

const SURVEY_STATUS_LABELS: Record<string, string> = {
  scheduled: "Programada",
  sent: "Enviada",
  completed: "Respondida",
  responded: "Respondida",
  expired: "Vencida",
};

function buildWaHref(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/[^\d]/g, "");
  if (digits.length < 7) return null;
  return `https://wa.me/${digits}`;
}

export function LeaseDetailModal({
  contract,
  open,
  initialTab = "summary",
  todayIso,
  currentMonthIso,
  canWriteLeases,
  canWriteBilling,
  isPending,
  openingPdfId,
  onClose,
  onRecordRentPaid,
  onOpenSettlement,
  onOpenAdjustment,
  onOpenSurvey,
  onOpenSettlementPdf,
}: LeaseDetailModalProps) {
  const [activeTab, setActiveTab] = useState<LeaseDetailTab>(initialTab);

  if (!open || !contract) return null;

  const statusMeta = CONTRACT_STATUS_META[contract.status];
  const daysToEnd = computeDaysUntil(contract.endDate, todayIso);
  const daysToAdj = computeDaysUntil(contract.nextAdjustmentDate, todayIso);
  const tenantWaHref = buildWaHref(contract.tenantPhone);
  const ownerWaHref = buildWaHref(contract.ownerPhone);
  const hasCurrentMonthSettlement = contract.settlements.some(
    (s) => s.periodMonth?.slice(0, 7) === currentMonthIso
  );

  const tabs: Array<{ id: LeaseDetailTab; label: string; count?: number }> = [
    { id: "summary", label: "Resumen" },
    {
      id: "payments",
      label: "Cobros y PDF",
      count: contract.settlements.length,
    },
    { id: "adjustments", label: "Ajustes ICL/IPC" },
    { id: "surveys", label: "Encuestas", count: contract.surveys.length },
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={contract.propertyTitle}
      subtitle={
        contract.propertyAddress
          ? `${contract.propertyAddress} · Inquilino: ${contract.tenantName}`
          : `Inquilino: ${contract.tenantName}`
      }
      maxWidth="2xl"
      preventClose={isPending}
    >
      <div className="space-y-4">
        {/* Encabezado ejecutivo del contrato */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--bg-inset)] px-4 py-3 ring-1 ring-inset ring-[var(--border-subtle)]">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                statusMeta.badgeClass
              )}
            >
              {statusMeta.label}
            </span>
            <Badge variant={contract.paidCurrentMonth ? "emerald" : "amber"} dot>
              {contract.paidCurrentMonth
                ? `Mes ${currentMonthIso} cobrado`
                : `Mes ${currentMonthIso} pendiente`}
            </Badge>
            {hasCurrentMonthSettlement ? (
              <Badge variant="emerald">Liquidado</Badge>
            ) : null}
          </div>

          <div className="text-right">
            <p className="font-mono text-lg font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
              {formatMoney(contract.monthlyRent, contract.currency)}
              <span className="text-xs font-normal text-[var(--text-muted)]">
                /mes
              </span>
            </p>
            <p className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
              Comisión {contract.ownerCommissionPct}% · Vence día{" "}
              {contract.paymentDueDay}
            </p>
          </div>
        </div>

        {/* Pestañas internas ordenadas */}
        <div
          role="tablist"
          aria-label="Secciones del contrato"
          className="grid grid-cols-2 gap-1 rounded-2xl bg-[var(--bg-inset)] p-1 ring-1 ring-inset ring-[var(--border-subtle)] sm:grid-cols-4"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-semibold transition-all duration-150",
                activeTab === tab.id
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm ring-1 ring-inset ring-[var(--border-subtle)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined ? (
                <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                  {tab.count}
                </span>
              ) : null}
            </button>
          ))}
        </div>

        {/* PESTAÑA 1: RESUMEN */}
        {activeTab === "summary" ? (
          <div className="animate-gest-fade-up space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              {/* Inquilino */}
              <InsetTile padding="md" className="space-y-2">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <User className="h-3.5 w-3.5 text-amber-500" />
                  Inquilino
                </p>
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {contract.tenantName}
                </p>
                {contract.tenantPhone ? (
                  <p className="font-mono text-xs text-[var(--text-secondary)]">
                    {contract.tenantPhone}
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {sanitizeTelHref(contract.tenantPhone) ? (
                    <a
                      href={sanitizeTelHref(contract.tenantPhone)!}
                      className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-semibold text-[var(--text-primary)]"
                    >
                      <Phone className="h-3 w-3 text-emerald-500" />
                      Llamar
                    </a>
                  ) : null}
                  {tenantWaHref ? (
                    <a
                      href={tenantWaHref}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-7 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
                    >
                      <MessageCircle className="h-3 w-3" />
                      WhatsApp
                    </a>
                  ) : null}
                  <Link
                    href={`/chat?contactId=${contract.tenantContactId}&startChat=1`}
                    prefetch
                    className="inline-flex h-7 items-center gap-1 rounded-full bg-emerald-600 px-2.5 text-[11px] font-semibold text-white dark:bg-emerald-400 dark:text-[#090A0A]"
                  >
                    <MessageSquare className="h-3 w-3" />
                    Chat en Gest
                  </Link>
                </div>
              </InsetTile>

              {/* Propietario */}
              <InsetTile padding="md" className="space-y-2">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <User className="h-3.5 w-3.5 text-emerald-500" />
                  Propietario
                </p>
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {contract.ownerName ?? "Sin propietario vinculado"}
                </p>
                {contract.ownerPhone ? (
                  <p className="font-mono text-xs text-[var(--text-secondary)]">
                    {contract.ownerPhone}
                  </p>
                ) : null}
                {contract.ownerContactId ? (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {sanitizeTelHref(contract.ownerPhone) ? (
                      <a
                        href={sanitizeTelHref(contract.ownerPhone)!}
                        className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-semibold text-[var(--text-primary)]"
                      >
                        <Phone className="h-3 w-3 text-emerald-500" />
                        Llamar
                      </a>
                    ) : null}
                    {ownerWaHref ? (
                      <a
                        href={ownerWaHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-7 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
                      >
                        <MessageCircle className="h-3 w-3" />
                        WhatsApp
                      </a>
                    ) : null}
                    <Link
                      href={`/chat?contactId=${contract.ownerContactId}&startChat=1`}
                      prefetch
                      className="inline-flex h-7 items-center gap-1 rounded-full bg-emerald-600 px-2.5 text-[11px] font-semibold text-white dark:bg-emerald-400 dark:text-[#090A0A]"
                    >
                      <MessageSquare className="h-3 w-3" />
                      Chat en Gest
                    </Link>
                  </div>
                ) : null}
              </InsetTile>
            </div>

            {/* Datos de vigencia y propiedad */}
            <InsetTile padding="md" className="space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <p className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                    <Building2 className="h-3.5 w-3.5 text-emerald-500" />
                    {contract.propertyTitle}
                  </p>
                  {contract.propertyAddress ? (
                    <p className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                      <MapPin className="h-3 w-3 text-[var(--text-muted)]" />
                      {contract.propertyAddress}
                    </p>
                  ) : null}
                </div>
                <Link
                  href={`/properties?propertyId=${contract.propertyId}`}
                  prefetch
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                >
                  Ver propiedad
                  <ArrowUpRight className="h-3 w-3" />
                </Link>
              </div>

              <div className="grid grid-cols-2 gap-3 border-t border-[var(--border-subtle)] pt-2.5 sm:grid-cols-3">
                <div>
                  <span className="block text-[11px] text-[var(--text-muted)]">
                    Vigencia
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                    {contract.startDate} → {contract.endDate}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-[var(--text-muted)]">
                    Restan
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                    {daysToEnd === null
                      ? "—"
                      : daysToEnd < 0
                        ? `Venció hace ${Math.abs(daysToEnd)}d`
                        : `${daysToEnd} días`}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-[var(--text-muted)]">
                    Índice de ajuste
                  </span>
                  <span className="font-mono font-semibold text-[var(--text-primary)]">
                    {contract.adjustmentIndex}
                    {contract.adjustmentFrequencyMonths
                      ? ` · c/${contract.adjustmentFrequencyMonths}m`
                      : ""}
                  </span>
                </div>
              </div>

              {contract.notes ? (
                <p className="border-t border-[var(--border-subtle)] pt-2 text-[var(--text-secondary)]">
                  {contract.notes}
                </p>
              ) : null}
            </InsetTile>
          </div>
        ) : null}

        {/* PESTAÑA 2: COBROS Y LIQUIDACIÓN PDF (Horizonte 0 intacto) */}
        {activeTab === "payments" ? (
          <div className="animate-gest-fade-up space-y-3.5">
            {contract.pendingOwnerMaintenanceTotal > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/25 bg-amber-500/[0.08] px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-400/25 dark:text-amber-200">
                <span className="flex items-center gap-2">
                  <Wrench className="h-4 w-4 shrink-0" />
                  <span>
                    Mantenimiento pendiente a descontar al propietario (
                    {contract.pendingOwnerMaintenanceWorkOrderIds.length} orden/es
                    en {contract.currency}):{" "}
                    <strong className="font-mono tabular-nums">
                      {formatMoney(
                        contract.pendingOwnerMaintenanceTotal,
                        contract.currency
                      )}
                    </strong>
                  </span>
                </span>
              </div>
            ) : null}

            {/* Acciones financieras del mes */}
            {canWriteLeases && canWriteBilling ? (
              <div className="flex flex-wrap items-center gap-2">
                {!contract.paidCurrentMonth ? (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={isPending}
                    onClick={() => onRecordRentPaid(contract)}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Registrar cobro {currentMonthIso}
                  </Button>
                ) : null}

                <Button
                  variant={contract.paidCurrentMonth ? "primary" : "secondary"}
                  size="sm"
                  disabled={isPending}
                  onClick={() => onOpenSettlement(contract)}
                >
                  <Wallet className="h-3.5 w-3.5" />
                  Liquidar al propietario (PDF)
                </Button>

                <Link
                  href="/billing"
                  prefetch
                  className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                >
                  Ver libro en Facturación
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ) : null}

            {/* Historial de liquidaciones emitidas (descarga PDF bajo demanda) */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                Liquidaciones emitidas ({contract.settlements.length})
              </p>

              {contract.settlements.length === 0 ? (
                <InsetTile padding="md" className="text-xs text-[var(--text-muted)]">
                  Todavía no se emitieron liquidaciones para este contrato.
                </InsetTile>
              ) : (
                <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                  {contract.settlements.map((st) => (
                    <InsetTile
                      key={st.id}
                      padding="sm"
                      className="flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                            {st.periodMonth?.slice(0, 7) ?? "Período"}
                          </span>
                          <span className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                            Neto {formatMoney(st.netAmount, st.currency)}
                          </span>
                        </div>
                        <p className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                          Bruto {formatMoney(st.grossAmount, st.currency)} · Com.{" "}
                          {formatMoney(st.commissionAmount, st.currency)}
                          {st.deductionsAmount > 0
                            ? ` · Gastos -${formatMoney(st.deductionsAmount, st.currency)}`
                            : ""}
                        </p>
                      </div>

                      {st.hasPdf ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={openingPdfId !== null}
                          onClick={() => onOpenSettlementPdf(st.id)}
                        >
                          {openingPdfId === st.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <FileText className="h-3.5 w-3.5 text-emerald-500" />
                          )}
                          Descargar PDF
                        </Button>
                      ) : null}
                    </InsetTile>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}

        {/* PESTAÑA 3: AJUSTES ICL/IPC */}
        {activeTab === "adjustments" ? (
          <div className="animate-gest-fade-up space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-3">
              <InsetTile padding="md" className="space-y-1">
                <span className="text-[11px] text-[var(--text-muted)]">
                  Índice acordado
                </span>
                <p className="font-mono text-base font-semibold text-[var(--text-primary)]">
                  {contract.adjustmentIndex}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {contract.adjustmentFrequencyMonths
                    ? `Cada ${contract.adjustmentFrequencyMonths} meses`
                    : "Sin frecuencia"}
                </p>
              </InsetTile>

              <InsetTile padding="md" className="space-y-1">
                <span className="text-[11px] text-[var(--text-muted)]">
                  Próximo ajuste
                </span>
                <p className="font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
                  {contract.nextAdjustmentDate ?? "No programado"}
                </p>
                {daysToAdj !== null ? (
                  <p
                    className={cn(
                      "flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums",
                      daysToAdj <= 15
                        ? "text-amber-700 dark:text-amber-300"
                        : "text-[var(--text-secondary)]"
                    )}
                  >
                    {daysToAdj <= 15 ? (
                      <AlertTriangle className="h-3 w-3" />
                    ) : (
                      <CalendarClock className="h-3 w-3" />
                    )}
                    {daysToAdj < 0
                      ? `Vencido hace ${Math.abs(daysToAdj)}d`
                      : daysToAdj === 0
                        ? "Aplica hoy"
                        : `En ${daysToAdj} días`}
                  </p>
                ) : null}
              </InsetTile>

              <InsetTile padding="md" className="space-y-1">
                <span className="text-[11px] text-[var(--text-muted)]">
                  Último ajuste aplicado
                </span>
                <p className="font-mono text-base font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {contract.lastAdjustmentPct !== null
                    ? `+${contract.lastAdjustmentPct}%`
                    : "Sin ajustes previos"}
                </p>
                {contract.lastAdjustmentAt ? (
                  <p className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                    {contract.lastAdjustmentAt.slice(0, 10)}
                  </p>
                ) : null}
              </InsetTile>
            </div>

            {canWriteLeases ? (
              <div className="flex items-center justify-end">
                <Button
                  variant="primary"
                  size="sm"
                  disabled={isPending}
                  onClick={() => onOpenAdjustment(contract)}
                >
                  <Percent className="h-3.5 w-3.5" />
                  Aplicar ajuste manual ({contract.adjustmentIndex})
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* PESTAÑA 4: ENCUESTAS TRIMESTRALES */}
        {activeTab === "surveys" ? (
          <div className="animate-gest-fade-up space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                Encuestas trimestrales al inquilino ({contract.surveys.length})
              </p>
              {canWriteLeases ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={isPending}
                  onClick={() => onOpenSurvey(contract)}
                >
                  <Star className="h-3.5 w-3.5 text-amber-500" />
                  Registrar encuesta
                </Button>
              ) : null}
            </div>

            {contract.surveys.length === 0 ? (
              <InsetTile padding="md" className="text-xs text-[var(--text-muted)]">
                No hay encuestas registradas todavía para este contrato.
              </InsetTile>
            ) : (
              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {contract.surveys.map((sv) => (
                  <InsetTile key={sv.id} padding="sm" className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {sv.periodLabel}
                      </span>
                      <div className="flex items-center gap-2">
                        {sv.score !== null ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-amber-800 dark:text-amber-300">
                            <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                            {sv.score}/10
                          </span>
                        ) : null}
                        <Badge variant="neutral">
                          {SURVEY_STATUS_LABELS[sv.status] ?? sv.status}
                        </Badge>
                      </div>
                    </div>
                    {sv.feedback ? (
                      <p className="text-[var(--text-secondary)]">
                        {sv.feedback}
                      </p>
                    ) : null}
                  </InsetTile>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
