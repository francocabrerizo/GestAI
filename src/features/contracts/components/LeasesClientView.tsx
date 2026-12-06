"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  FileText,
  Loader2,
  MessageSquare,
  Percent,
  Plus,
  Search,
  Sparkles,
  Star,
  User,
  Wallet,
} from "lucide-react";
import type { Currency } from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { openGestAiCopilot } from "@/shared/lib/copilot-events";
import { addMonthsToIsoDate } from "@/shared/lib/dates";
import { formatMoney } from "@/shared/lib/format";
import { EmptyState, InlineAlert, Modal } from "@/shared/ui";
import {
  applyContractAdjustmentAction,
  createContractAction,
  generateOwnerSettlementAction,
  recordRentPaymentAction,
  recordTenantSurveyAction,
} from "../actions";
import {
  calculateAdjustedRent,
  calculateOwnerSettlement,
  computeDaysUntil,
  CONTRACT_STATUS_META,
  type AdjustmentIndex,
  type ContractViewItem,
  type LeasesWorkspaceData,
} from "../domain";

const SURVEY_STATUS_LABELS: Record<string, string> = {
  scheduled: "Programada",
  sent: "Enviada",
  responded: "Respondida",
  expired: "Vencida",
};

interface LeasesClientViewProps {
  data: LeasesWorkspaceData;
  canUseAi: boolean;
}

export function LeasesClientView({ data, canUseAi }: LeasesClientViewProps) {
  const router = useRouter();
  const todayIso = data.todayIso;
  const [selectedId, setSelectedId] = useState<string | null>(
    data.contracts[0]?.id ?? null
  );
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastPdfUrl, setLastPdfUrl] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // Modals
  const [createOpen, setCreateOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [settlementOpen, setSettlementOpen] = useState(false);
  const [surveyOpen, setSurveyOpen] = useState(false);

  // Create contract state
  const [propertyId, setPropertyId] = useState("");
  const [tenantContactId, setTenantContactId] = useState("");
  const [ownerContactId, setOwnerContactId] = useState("");
  const [startDate, setStartDate] = useState(todayIso);
  const [endDate, setEndDate] = useState(() =>
    addMonthsToIsoDate(todayIso, 24)
  );
  const [monthlyRent, setMonthlyRent] = useState("");
  const [currency, setCurrency] = useState<Currency>(data.defaultCurrency);
  const [commissionPct, setCommissionPct] = useState("5");
  const [dueDay, setDueDay] = useState("10");
  const [adjustmentIndex, setAdjustmentIndex] =
    useState<AdjustmentIndex>("ICL");
  const [adjustmentFreq, setAdjustmentFreq] = useState("3");

  // Manual ICL/IPC adjustment state
  const [adjustPct, setAdjustPct] = useState("12");
  const [nextAdjustDate, setNextAdjustDate] = useState("");

  // Settlement modal state
  const [settlementPeriod, setSettlementPeriod] = useState(
    data.currentMonthIso
  );
  const [settlementRent, setSettlementRent] = useState("");
  const [settlementCommPct, setSettlementCommPct] = useState("5");
  const [settlementDeductions, setSettlementDeductions] = useState("0");
  const [settlementWorkOrderIds, setSettlementWorkOrderIds] = useState<
    string[]
  >([]);
  const [settlementNote, setSettlementNote] = useState("");
  const [settlementSendWa, setSettlementSendWa] = useState(true);

  // Tenant quarterly survey state
  const [surveyPeriodLabel, setSurveyPeriodLabel] = useState(
    `Trimestre ${data.currentMonthIso}`
  );
  const [surveyScore, setSurveyScore] = useState(9);
  const [surveyFeedback, setSurveyFeedback] = useState("");

  const filteredContracts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.contracts.filter((c) => {
      if (!q) return true;
      return [c.propertyTitle, c.tenantName, c.ownerName, c.adjustmentIndex]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [data.contracts, search]);

  const activeContract: ContractViewItem | null = useMemo(() => {
    if (!selectedId) return filteredContracts[0] ?? null;
    return (
      data.contracts.find((c) => c.id === selectedId) ??
      filteredContracts[0] ??
      null
    );
  }, [data.contracts, filteredContracts, selectedId]);

  // Official 3 KPIs per BRIEF.md
  const kpis = useMemo(() => {
    const activeList = data.contracts.filter(
      (c) => c.status === "active" || c.status === "expiring"
    );
    const rentByCurrency = { USD: 0, ARS: 0 };
    let paidCount = 0;
    for (const c of activeList) {
      rentByCurrency[c.currency] += c.monthlyRent;
      if (c.paidCurrentMonth) paidCount += 1;
    }
    const collectionPct =
      activeList.length > 0
        ? Math.round((paidCount / activeList.length) * 100)
        : 0;
    return {
      activeCount: activeList.length,
      paidCount,
      rentByCurrency,
      collectionPct,
    };
  }, [data.contracts]);

  // Right column: Próximos vencimientos (contract end dates & ICL/IPC adjustments)
  const upcomingAlerts = useMemo(() => {
    const items: Array<{
      id: string;
      contractId: string;
      title: string;
      subtitle: string;
      daysLeft: number;
      kind: "adjustment" | "expiration";
    }> = [];

    for (const c of data.contracts) {
      if (c.status !== "active" && c.status !== "expiring") continue;

      const adjDays = computeDaysUntil(c.nextAdjustmentDate, todayIso);
      if (adjDays !== null && adjDays <= 45) {
        items.push({
          id: `adj-${c.id}`,
          contractId: c.id,
          title: `Ajuste ${c.adjustmentIndex} — ${c.propertyTitle}`,
          subtitle: `Fecha: ${c.nextAdjustmentDate} · Inquilino: ${c.tenantName}`,
          daysLeft: adjDays,
          kind: "adjustment",
        });
      }

      const endDays = computeDaysUntil(c.endDate, todayIso);
      if (endDays !== null && endDays <= 90) {
        items.push({
          id: `end-${c.id}`,
          contractId: c.id,
          title: `Vencimiento — ${c.propertyTitle}`,
          subtitle: `Fin: ${c.endDate} · Inquilino: ${c.tenantName}`,
          daysLeft: endDays,
          kind: "expiration",
        });
      }
    }

    return items.sort((a, b) => a.daysLeft - b.daysLeft);
  }, [data.contracts, todayIso]);

  const settlementPreview = useMemo(() => {
    return calculateOwnerSettlement({
      rentAmount: Number(settlementRent) || 0,
      commissionPct: Number(settlementCommPct) || 0,
      deductionsAmount: Number(settlementDeductions) || 0,
    });
  }, [settlementRent, settlementCommPct, settlementDeductions]);

  function openSettlementForContract(contract: ContractViewItem) {
    setError(null);
    setSettlementPeriod(data.currentMonthIso);
    setSettlementRent(String(contract.monthlyRent));
    setSettlementCommPct(String(contract.ownerCommissionPct));
    setSettlementDeductions(String(contract.pendingOwnerMaintenanceTotal || 0));
    setSettlementWorkOrderIds(contract.pendingOwnerMaintenanceWorkOrderIds);
    setSettlementNote(
      contract.pendingOwnerMaintenanceTotal > 0
        ? "Órdenes de mantenimiento a cargo propietario"
        : ""
    );
    setSettlementSendWa(data.zernioConfigured);
    setSettlementOpen(true);
  }

  function handleCreateContract(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isPending) return;
    setError(null);
    startTransition(async () => {
      const res = await createContractAction({
        propertyId,
        tenantContactId,
        ownerContactId: ownerContactId || undefined,
        status: "active",
        startDate,
        endDate,
        monthlyRent,
        currency,
        ownerCommissionPct: commissionPct,
        paymentDueDay: Number(dueDay) || 10,
        adjustmentIndex,
        adjustmentFrequencyMonths:
          adjustmentIndex === "NONE" ? undefined : Number(adjustmentFreq) || 3,
      });

      if (!res.ok || !res.data) {
        setError(res.error ?? "No se pudo crear el contrato.");
        return;
      }

      setSelectedId(res.data.contractId);
      setCreateOpen(false);
      setMonthlyRent("");
      router.refresh();
    });
  }

  function handleApplyAdjustment(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isPending || !activeContract) return;
    setError(null);
    setNotice(null);

    startTransition(async () => {
      const res = await applyContractAdjustmentAction({
        contractId: activeContract.id,
        adjustmentPct: adjustPct,
        nextAdjustmentDate: nextAdjustDate || undefined,
      });
      if (!res.ok || !res.data) {
        setError(res.error ?? "No se pudo aplicar el ajuste.");
        return;
      }
      setAdjustOpen(false);
      setNotice(
        `Canon actualizado de ${formatMoney(
          res.data.previousRent,
          activeContract.currency
        )} a ${formatMoney(res.data.newRent, activeContract.currency)} (+${adjustPct}%).`
      );
      router.refresh();
    });
  }

  function handleRecordRentPaid(contract: ContractViewItem) {
    if (isPending) return;
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const res = await recordRentPaymentAction({
        contractId: contract.id,
        periodMonth: data.currentMonthIso,
        amount: contract.monthlyRent,
        paymentMethod: "Transferencia",
      });
      if (!res.ok) {
        setError(res.error ?? "No se pudo registrar el cobro.");
        return;
      }
      setNotice(
        `Cobro de alquiler (${data.currentMonthIso}) registrado en Facturación.`
      );
      router.refresh();
    });
  }

  function handleGenerateSettlement(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isPending || !activeContract) return;
    setError(null);
    setNotice(null);
    setLastPdfUrl(null);

    startTransition(async () => {
      const res = await generateOwnerSettlementAction({
        contractId: activeContract.id,
        periodMonth: settlementPeriod,
        rentAmount: settlementRent,
        commissionPct: settlementCommPct,
        deductionsAmount: settlementDeductions,
        deductionsNote: settlementNote,
        sendViaWhatsApp: settlementSendWa,
        settledWorkOrderIds:
          Number(settlementDeductions) > 0 ? settlementWorkOrderIds : [],
      });

      if (!res.ok || !res.data) {
        setError(res.error ?? "No se pudo generar la liquidación.");
        return;
      }

      setSettlementOpen(false);
      setLastPdfUrl(res.data.pdfSignedUrl);
      setNotice(
        res.notice ??
          (res.data.whatsappSent
            ? "Liquidación PDF generada en archivo privado y enviada por WhatsApp al propietario."
            : "Liquidación PDF generada y guardada en archivo privado.")
      );
      router.refresh();
    });
  }

  function handleRecordSurvey(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isPending || !activeContract) return;
    setError(null);
    startTransition(async () => {
      const res = await recordTenantSurveyAction({
        contractId: activeContract.id,
        periodLabel: surveyPeriodLabel,
        score: surveyScore,
        feedback: surveyFeedback,
      });
      if (!res.ok) {
        setError(res.error ?? "No se pudo guardar la encuesta.");
        return;
      }
      setSurveyOpen(false);
      setSurveyFeedback("");
      setNotice("Encuesta trimestral registrada en el historial del contrato.");
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            Alquileres
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Contratos vigentes, alertas de ajuste manual ICL/IPC, liquidaciones
            PDF al propietario y encuestas trimestrales al inquilino.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canUseAi ? (
            <button
              type="button"
              onClick={() =>
                openGestAiCopilot(
                  `Analiza mi cartera de alquileres (${kpis.activeCount} contratos vigentes, cobranza ${kpis.collectionPct}%) y ayúdame a gestionar próximos ajustes o vencimientos.`
                )
              }
              className="inline-flex h-10 items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:text-emerald-300"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Gestionar con Gest AI
            </button>
          ) : null}

          {data.canWriteLeases ? (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setCreateOpen(true);
              }}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
            >
              <Plus className="h-4 w-4" />
              Nuevo contrato
            </button>
          ) : null}
        </div>
      </header>

      {/* 3 Official KPIs per BRIEF.md */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-3xl border border-zinc-200/70 bg-white p-5 dark:border-white/[0.06] dark:bg-[#111313]">
          <p className="text-xs font-medium text-zinc-500">
            Contratos vigentes
          </p>
          <p className="mt-2 font-mono text-3xl font-semibold text-zinc-950 tabular-nums dark:text-zinc-50">
            {kpis.activeCount}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            {kpis.paidCount} con alquiler cobrado en {data.currentMonthIso}
          </p>
        </div>

        <div className="rounded-3xl border border-zinc-200/70 bg-white p-5 dark:border-white/[0.06] dark:bg-[#111313]">
          <p className="text-xs font-medium text-zinc-500">
            Renta mensual total
          </p>
          <div className="mt-2 space-y-0.5 font-mono">
            <p className="text-xl font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
              {formatMoney(kpis.rentByCurrency.ARS, "ARS")}
            </p>
            <p className="text-sm font-medium text-zinc-700 tabular-nums dark:text-zinc-300">
              {formatMoney(kpis.rentByCurrency.USD, "USD")}
            </p>
          </div>
        </div>

        <div className="rounded-3xl border border-zinc-200/70 bg-white p-5 dark:border-white/[0.06] dark:bg-[#111313]">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-zinc-500">
              Cobranza del mes
            </p>
            <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              {kpis.collectionPct}%
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-semibold text-zinc-950 tabular-nums dark:text-zinc-50">
            {kpis.paidCount}/{kpis.activeCount}
          </p>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-200/70 dark:bg-white/[0.08]">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${kpis.collectionPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Search bar */}
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por propiedad, inquilino o propietario..."
          className="h-10 w-full rounded-full border border-zinc-200/80 bg-white pl-10 pr-4 text-xs text-zinc-900 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-100"
        />
      </div>

      {error && !createOpen && !adjustOpen && !settlementOpen && !surveyOpen ? (
        <InlineAlert
          variant="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      ) : null}

      {notice ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
          <span>{notice}</span>
          <div className="flex items-center gap-3">
            {lastPdfUrl ? (
              <a
                href={lastPdfUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-3 py-1 font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                <FileText className="h-3.5 w-3.5" />
                Descargar PDF
              </a>
            ) : null}
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="hover:underline"
            >
              Cerrar
            </button>
          </div>
        </div>
      ) : null}

      {/* Official 3-Column Leases View per BRIEF.md */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Column 1: Active Contract Detail (5 cols) */}
        <section className="rounded-3xl border border-zinc-200/70 bg-white p-5 lg:col-span-5 dark:border-white/[0.06] dark:bg-[#111313]">
          {!activeContract ? (
            <div className="flex h-full min-h-[340px] items-center justify-center">
              <EmptyState
                icon={<Building2 className="h-5 w-5" />}
                title="Sin contrato seleccionado"
                description="Crea o selecciona un contrato para gestionar ajustes ICL/IPC, cobros y liquidaciones PDF al propietario."
              />
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-[10px] font-semibold",
                      CONTRACT_STATUS_META[activeContract.status].badgeClass
                    )}
                  >
                    {CONTRACT_STATUS_META[activeContract.status].label}
                  </span>
                  <h2 className="mt-2 break-words text-lg font-semibold text-zinc-950 dark:text-zinc-100">
                    {activeContract.propertyTitle}
                  </h2>
                  {activeContract.propertyAddress ? (
                    <p className="break-words text-xs text-zinc-500 dark:text-zinc-400">
                      {activeContract.propertyAddress}
                    </p>
                  ) : null}
                </div>

                <div className="shrink-0 text-right">
                  <p className="font-mono text-lg font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                    {formatMoney(
                      activeContract.monthlyRent,
                      activeContract.currency
                    )}
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Comisión {activeContract.ownerCommissionPct}% · Día{" "}
                    {activeContract.paymentDueDay}
                  </p>
                </div>
              </div>

              {/* Parties */}
              <div className="grid grid-cols-2 gap-2.5 rounded-2xl border border-zinc-200/70 bg-[#F7F9F8] p-3 text-xs dark:border-white/[0.06] dark:bg-[#090A0A]">
                <div className="min-w-0">
                  <span className="text-[10px] font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                    Inquilino
                  </span>
                  <p className="mt-0.5 truncate font-semibold text-zinc-900 dark:text-zinc-100">
                    {activeContract.tenantName}
                  </p>
                  <p className="truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                    {activeContract.tenantPhone || "Sin teléfono"}
                  </p>
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                    Propietario
                  </span>
                  <p className="mt-0.5 truncate font-semibold text-zinc-900 dark:text-zinc-100">
                    {activeContract.ownerName || "No asignado"}
                  </p>
                  <p className="truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                    {activeContract.ownerPhone || "Sin teléfono"}
                  </p>
                </div>
              </div>

              {/* ICL/IPC Adjustment Status Card */}
              <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.07] p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-300">
                    <Percent className="h-3.5 w-3.5" />
                    Ajuste {activeContract.adjustmentIndex}
                    {activeContract.adjustmentFrequencyMonths
                      ? ` cada ${activeContract.adjustmentFrequencyMonths} meses`
                      : ""}
                  </div>
                  {data.canWriteLeases ? (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setNextAdjustDate("");
                        setAdjustOpen(true);
                      }}
                      className="rounded-full bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-amber-900 transition-colors hover:bg-amber-500/30 dark:text-amber-200"
                    >
                      Aplicar % manual
                    </button>
                  ) : null}
                </div>
                <p className="mt-1 text-[11px] text-amber-800/90 dark:text-amber-200/80">
                  Próximo ajuste:{" "}
                  <strong className="font-mono">
                    {activeContract.nextAdjustmentDate || "Sin fecha definida"}
                  </strong>
                  {activeContract.lastAdjustmentPct !== null
                    ? ` · Último aplicado: +${activeContract.lastAdjustmentPct}%`
                    : ""}
                </p>
              </div>

              {/* Primary Operations */}
              <div className="flex flex-wrap gap-2">
                {data.canWriteLeases &&
                data.canWriteBilling &&
                !activeContract.paidCurrentMonth ? (
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleRecordRentPaid(activeContract)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-500 px-3.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
                  >
                    {isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    {isPending
                      ? "Registrando..."
                      : `Registrar cobro ${data.currentMonthIso}`}
                  </button>
                ) : activeContract.paidCurrentMonth ? (
                  <span className="inline-flex h-9 items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-3.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Mes {data.currentMonthIso} cobrado
                  </span>
                ) : null}

                {data.canWriteLeases && data.canWriteBilling ? (
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => openSettlementForContract(activeContract)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-emerald-500/35 bg-white px-3.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/10 disabled:opacity-50 dark:bg-[#090A0A] dark:text-emerald-300"
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    Liquidar al propietario (PDF)
                  </button>
                ) : null}

                {data.canWriteLeases ? (
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => {
                      setError(null);
                      setSurveyOpen(true);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-zinc-200/80 px-3.5 text-xs font-medium text-zinc-700 transition-colors hover:border-emerald-500/40 disabled:opacity-50 dark:border-white/[0.08] dark:text-zinc-200"
                  >
                    <Star className="h-3.5 w-3.5 text-emerald-500" />
                    Encuesta trimestral
                  </button>
                ) : null}
              </div>

              {/* Recent Owner Settlements PDFs */}
              <div className="border-t border-zinc-200/70 pt-3 dark:border-white/[0.06]">
                <h3 className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Liquidaciones generadas ({activeContract.settlements.length})
                </h3>
                {activeContract.settlements.length === 0 ? (
                  <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                    Aún no generaste liquidaciones mensuales para este contrato.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {activeContract.settlements.slice(0, 4).map((st) => (
                      <li
                        key={st.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200/70 bg-[#F7F9F8] px-3 py-2 text-xs dark:border-white/[0.06] dark:bg-[#090A0A]"
                      >
                        <div>
                          <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                            {st.periodMonth?.slice(0, 7) ?? "Período"}
                          </span>
                          <span className="ml-2 font-mono text-emerald-600 dark:text-emerald-400">
                            Neto {formatMoney(st.netAmount, st.currency)}
                          </span>
                        </div>
                        {st.pdfSignedUrl ? (
                          <a
                            href={st.pdfSignedUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            PDF
                          </a>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Quarterly Surveys */}
              {activeContract.surveys.length > 0 ? (
                <div className="border-t border-zinc-200/70 pt-3 dark:border-white/[0.06]">
                  <h3 className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Encuestas trimestrales al inquilino (
                    {activeContract.surveys.length})
                  </h3>
                  <ul className="mt-2 space-y-1.5">
                    {activeContract.surveys.slice(0, 3).map((sv) => (
                      <li
                        key={sv.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200/70 bg-[#F7F9F8] px-3 py-2 text-xs dark:border-white/[0.06] dark:bg-[#090A0A]"
                      >
                        <span className="text-zinc-700 dark:text-zinc-300">
                          {sv.periodLabel}
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                          {sv.score !== null
                            ? `${sv.score}/10`
                            : (SURVEY_STATUS_LABELS[sv.status] ?? sv.status)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          )}
        </section>

        {/* Column 2: Contracts List (4 cols) */}
        <section className="rounded-3xl border border-zinc-200/70 bg-white p-4 lg:col-span-4 dark:border-white/[0.06] dark:bg-[#111313]">
          <h2 className="mb-3 px-1 text-sm font-semibold text-zinc-950 dark:text-zinc-100">
            Contratos ({filteredContracts.length})
          </h2>

          {filteredContracts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-300/80 py-10 text-center text-xs text-zinc-500 dark:border-white/[0.08]">
              Sin contratos registrados aún.
            </div>
          ) : (
            <div className="space-y-2">
              {filteredContracts.map((contract) => {
                const isSelected = activeContract?.id === contract.id;
                return (
                  <button
                    key={contract.id}
                    type="button"
                    onClick={() => setSelectedId(contract.id)}
                    className={cn(
                      "w-full rounded-2xl border p-3.5 text-left transition-colors",
                      isSelected
                        ? "border-emerald-500/50 bg-emerald-500/[0.08] dark:border-emerald-400/45 dark:bg-emerald-400/[0.09]"
                        : "border-zinc-200/70 bg-[#F7F9F8]/70 hover:bg-white dark:border-white/[0.06] dark:bg-[#090A0A]/70 dark:hover:bg-[#151818]"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-zinc-950 dark:text-zinc-100">
                        {contract.propertyTitle}
                      </span>
                      <span className="shrink-0 font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                        {formatMoney(contract.monthlyRent, contract.currency)}
                      </span>
                    </div>

                    <div className="mt-1 flex items-center gap-1.5 text-[11px] text-zinc-500">
                      <User className="h-3 w-3" />
                      <span className="truncate">{contract.tenantName}</span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                      <span
                        className={cn(
                          "rounded-full border px-2 py-0.5 font-semibold",
                          contract.paidCurrentMonth
                            ? "border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                            : "border-amber-500/25 bg-amber-500/12 text-amber-800 dark:text-amber-300"
                        )}
                      >
                        {contract.paidCurrentMonth
                          ? "Mes pago"
                          : `Vence día ${contract.paymentDueDay}`}
                      </span>

                      <span className="font-mono text-zinc-500 dark:text-zinc-400">
                        Fin: {contract.endDate}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Column 3: Próximos vencimientos & Alertas ICL/IPC (3 cols) */}
        <aside className="rounded-3xl border border-zinc-200/70 bg-white p-4 lg:col-span-3 dark:border-white/[0.06] dark:bg-[#111313]">
          <div className="mb-3 flex items-center gap-2 px-1">
            <CalendarClock className="h-4 w-4 text-emerald-500" />
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
              Próximos vencimientos
            </h2>
          </div>

          {upcomingAlerts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-300/80 px-3 py-10 text-center text-xs text-zinc-500 dark:border-white/[0.08]">
              Sin ajustes ICL/IPC ni vencimientos de contrato en los próximos
              días.
            </div>
          ) : (
            <div className="space-y-2.5">
              {upcomingAlerts.map((alert) => (
                <button
                  key={alert.id}
                  type="button"
                  onClick={() => setSelectedId(alert.contractId)}
                  className="w-full rounded-2xl border border-zinc-200/70 bg-[#F7F9F8] p-3 text-left transition-colors hover:border-amber-500/40 dark:border-white/[0.06] dark:bg-[#090A0A]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                        alert.daysLeft <= 0
                          ? "bg-red-500/15 text-red-700 dark:text-red-300"
                          : "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                      )}
                    >
                      <AlertTriangle className="h-2.5 w-2.5" />
                      {alert.daysLeft <= 0
                        ? `Vencido (${Math.abs(alert.daysLeft)}d)`
                        : `En ${alert.daysLeft} días`}
                    </span>
                    <span className="text-[10px] font-medium uppercase text-zinc-500 dark:text-zinc-400">
                      {alert.kind === "adjustment" ? "Ajuste" : "Fin"}
                    </span>
                  </div>
                  <p className="mt-1.5 break-words text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    {alert.title}
                  </p>
                  <p className="mt-0.5 break-words text-[11px] text-zinc-500 dark:text-zinc-400">
                    {alert.subtitle}
                  </p>
                </button>
              ))}
            </div>
          )}
        </aside>
      </div>

      {/* Modal: Nuevo contrato */}
      <Modal
        open={createOpen}
        onClose={() => {
          setError(null);
          setCreateOpen(false);
        }}
        title="Nuevo contrato de alquiler"
        maxWidth="2xl"
        preventClose={isPending}
      >
        <form onSubmit={handleCreateContract} className="space-y-3.5">
          {error ? (
            <InlineAlert
              variant="error"
              message={error}
              onDismiss={() => setError(null)}
            />
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Propiedad *
              </label>
              <select
                required
                value={propertyId}
                onChange={(e) => {
                  setPropertyId(e.target.value);
                  const prop = data.properties.find(
                    (p) => p.id === e.target.value
                  );
                  if (prop?.ownerContactId) {
                    setOwnerContactId(prop.ownerContactId);
                  }
                }}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="">Selecciona una propiedad...</option>
                {data.properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Inquilino *
              </label>
              <select
                required
                value={tenantContactId}
                onChange={(e) => setTenantContactId(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="">Selecciona inquilino...</option>
                {data.contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Propietario
              </label>
              <select
                value={ownerContactId}
                onChange={(e) => setOwnerContactId(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="">Opcional</option>
                {data.contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Inicio *
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-xs text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Vencimiento *
              </label>
              <input
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-xs text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Alquiler mensual *
              </label>
              <input
                type="number"
                required
                min="0"
                step="0.01"
                value={monthlyRent}
                onChange={(e) => setMonthlyRent(e.target.value)}
                placeholder="Ej. 650000"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 font-mono text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Moneda
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as Currency)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="ARS">ARS</option>
                <option value="USD">USD</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Comisión %
              </label>
              <input
                type="number"
                min="0"
                max="100"
                step="0.5"
                value={commissionPct}
                onChange={(e) => setCommissionPct(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Índice de ajuste
              </label>
              <select
                value={adjustmentIndex}
                onChange={(e) =>
                  setAdjustmentIndex(e.target.value as AdjustmentIndex)
                }
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="ICL">ICL (manual)</option>
                <option value="IPC">IPC (manual)</option>
                <option value="FIXED">Fijo escalonado</option>
                <option value="NONE">Sin ajuste</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Frecuencia (meses)
              </label>
              <input
                type="number"
                min="1"
                max="24"
                disabled={adjustmentIndex === "NONE"}
                value={adjustmentFreq}
                onChange={(e) => setAdjustmentFreq(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-sm text-zinc-950 disabled:opacity-50 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Día vencimiento pago
              </label>
              <input
                type="number"
                min="1"
                max="28"
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={isPending}
              onClick={() => {
                setError(null);
                setCreateOpen(false);
              }}
              className="h-10 rounded-full border border-zinc-200/80 px-4 text-xs font-medium text-zinc-700 disabled:opacity-50 dark:border-white/[0.08] dark:text-zinc-300"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={
                isPending || !propertyId || !tenantContactId || !monthlyRent
              }
              className="inline-flex h-10 items-center gap-2 rounded-full bg-emerald-500 px-5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
            >
              {isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : null}
              {isPending ? "Creando..." : "Crear contrato"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Aplicar ajuste manual ICL/IPC */}
      <Modal
        open={Boolean(adjustOpen && activeContract)}
        onClose={() => {
          setError(null);
          setAdjustOpen(false);
        }}
        title={
          activeContract
            ? `Aplicar ajuste manual (${activeContract.adjustmentIndex})`
            : "Aplicar ajuste manual"
        }
        subtitle={
          activeContract
            ? `Ingresa el porcentaje oficial publicado para recalcular el canon mensual de ${activeContract.propertyTitle}.`
            : undefined
        }
        maxWidth="md"
        preventClose={isPending}
      >
        {activeContract ? (
          <form onSubmit={handleApplyAdjustment} className="space-y-4">
            {error ? (
              <InlineAlert
                variant="error"
                message={error}
                onDismiss={() => setError(null)}
              />
            ) : null}

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Porcentaje de ajuste (%) *
              </label>
              <input
                type="number"
                required
                step="0.01"
                value={adjustPct}
                onChange={(e) => setAdjustPct(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 font-mono text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
              <p className="mt-1.5 font-mono text-xs text-emerald-600 dark:text-emerald-400">
                Nuevo canon estimado:{" "}
                {formatMoney(
                  calculateAdjustedRent(
                    activeContract.monthlyRent,
                    Number(adjustPct) || 0
                  ),
                  activeContract.currency
                )}
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Próxima fecha de ajuste (opcional, se calcula automática si
                queda vacía)
              </label>
              <input
                type="date"
                value={nextAdjustDate}
                onChange={(e) => setNextAdjustDate(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-xs text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isPending}
                onClick={() => {
                  setError(null);
                  setAdjustOpen(false);
                }}
                className="h-9 rounded-full border border-zinc-200/80 px-4 text-xs font-medium text-zinc-700 disabled:opacity-50 dark:border-white/[0.08] dark:text-zinc-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
              >
                {isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : null}
                {isPending ? "Aplicando..." : "Aplicar ajuste"}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Modal: Liquidación Mensual al Propietario (PDF + WhatsApp) */}
      <Modal
        open={Boolean(settlementOpen && activeContract)}
        onClose={() => {
          setError(null);
          setSettlementOpen(false);
        }}
        title="Liquidación mensual al propietario"
        maxWidth="lg"
        preventClose={isPending}
      >
        {activeContract ? (
          <form onSubmit={handleGenerateSettlement} className="space-y-3.5">
            {error ? (
              <InlineAlert
                variant="error"
                message={error}
                onDismiss={() => setError(null)}
              />
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Período *
                </label>
                <input
                  type="month"
                  required
                  value={settlementPeriod}
                  onChange={(e) => setSettlementPeriod(e.target.value)}
                  className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-xs text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Alquiler ({activeContract.currency}) *
                </label>
                <input
                  type="number"
                  required
                  min="0"
                  step="0.01"
                  value={settlementRent}
                  onChange={(e) => setSettlementRent(e.target.value)}
                  className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Comisión (%)
                </label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  value={settlementCommPct}
                  onChange={(e) => setSettlementCommPct(e.target.value)}
                  className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Gastos / Mantenimiento ({activeContract.currency})
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={settlementDeductions}
                  onChange={(e) => setSettlementDeductions(e.target.value)}
                  className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Detalle de gastos (opcional)
              </label>
              <input
                type="text"
                value={settlementNote}
                onChange={(e) => setSettlementNote(e.target.value)}
                placeholder="Ej. Reparación calefón a cargo propietario"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            {/* Live math preview */}
            <div className="space-y-1.5 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.07] p-4 font-mono text-xs">
              <div className="flex justify-between text-zinc-700 dark:text-zinc-300">
                <span>Alquiler cobrado</span>
                <span>
                  {formatMoney(
                    settlementPreview.grossRent,
                    activeContract.currency
                  )}
                </span>
              </div>
              <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                <span>(-) Comisión ({settlementCommPct}%)</span>
                <span>
                  -
                  {formatMoney(
                    settlementPreview.commissionAmount,
                    activeContract.currency
                  )}
                </span>
              </div>
              <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                <span>(-) Gastos / Mantenimiento</span>
                <span>
                  -
                  {formatMoney(
                    settlementPreview.deductionsAmount,
                    activeContract.currency
                  )}
                </span>
              </div>
              <div className="flex justify-between border-t border-emerald-500/25 pt-2 text-sm font-bold text-emerald-700 dark:text-emerald-300">
                <span>= NETO PROPIETARIO</span>
                <span>
                  {formatMoney(
                    settlementPreview.netOwnerAmount,
                    activeContract.currency
                  )}
                </span>
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={settlementSendWa}
                onChange={(e) => setSettlementSendWa(e.target.checked)}
                className="h-4 w-4 rounded accent-emerald-500"
              />
              <MessageSquare className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
              <span>
                Enviar resumen amigable + PDF por WhatsApp
                {!data.zernioConfigured
                  ? " (canal WhatsApp pendiente de conexión)"
                  : ""}
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isPending}
                onClick={() => {
                  setError(null);
                  setSettlementOpen(false);
                }}
                className="h-10 rounded-full border border-zinc-200/80 px-4 text-xs font-medium text-zinc-700 disabled:opacity-50 dark:border-white/[0.08] dark:text-zinc-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="inline-flex h-10 items-center gap-2 rounded-full bg-emerald-500 px-5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
              >
                {isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileText className="h-3.5 w-3.5" />
                )}
                {isPending ? "Generando..." : "Generar PDF y liquidar"}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Modal: Encuesta trimestral al inquilino */}
      <Modal
        open={Boolean(surveyOpen && activeContract)}
        onClose={() => {
          setError(null);
          setSurveyOpen(false);
        }}
        title="Encuesta trimestral al inquilino"
        subtitle={
          activeContract
            ? `Registra la respuesta de ${activeContract.tenantName} (escala 1 al 10).`
            : undefined
        }
        maxWidth="md"
        preventClose={isPending}
      >
        {activeContract ? (
          <form onSubmit={handleRecordSurvey} className="space-y-3.5">
            {error ? (
              <InlineAlert
                variant="error"
                message={error}
                onDismiss={() => setError(null)}
              />
            ) : null}

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Período / Etiqueta
              </label>
              <input
                type="text"
                required
                value={surveyPeriodLabel}
                onChange={(e) => setSurveyPeriodLabel(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Puntaje:{" "}
                <strong className="font-mono text-emerald-600 dark:text-emerald-400">
                  {surveyScore}/10
                </strong>
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setSurveyScore(n)}
                    className={cn(
                      "h-9 rounded-xl font-mono text-xs font-semibold transition-colors",
                      surveyScore === n
                        ? "bg-emerald-500 text-zinc-950"
                        : "border border-zinc-200/80 bg-[#F7F9F8] text-zinc-700 hover:border-emerald-500/40 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-300"
                    )}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Comentarios del inquilino
              </label>
              <textarea
                rows={2}
                value={surveyFeedback}
                onChange={(e) => setSurveyFeedback(e.target.value)}
                className="w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 py-2 text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isPending}
                onClick={() => {
                  setError(null);
                  setSurveyOpen(false);
                }}
                className="h-9 rounded-full border border-zinc-200/80 px-4 text-xs font-medium text-zinc-700 disabled:opacity-50 dark:border-white/[0.08] dark:text-zinc-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
              >
                {isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : null}
                {isPending ? "Guardando..." : "Guardar encuesta"}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
