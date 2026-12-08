"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  CalendarClock,
  CheckCircle2,
  FileKey2,
  FileText,
  Loader2,
  MapPin,
  Percent,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  User,
  Wallet,
  Wrench,
  X,
} from "lucide-react";
import type { Currency } from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { openGestAiCopilot } from "@/shared/lib/copilot-events";
import { addMonthsToIsoDate } from "@/shared/lib/dates";
import { formatMoney } from "@/shared/lib/format";
import { sanitizeExternalHttpUrl } from "@/shared/lib/safe-links";
import { normalizeSearchText } from "@/shared/lib/search";
import {
  Badge,
  Button,
  EmptyState,
  InlineAlert,
  InsetTile,
  Modal,
  PageHeader,
  SurfaceCard,
  useToast,
} from "@/shared/ui";
import {
  applyContractAdjustmentAction,
  createContractAction,
  generateOwnerSettlementAction,
  getSettlementPdfUrlAction,
  recordRentPaymentAction,
  recordTenantSurveyAction,
} from "../actions";
import {
  calculateAdjustedRent,
  calculateOwnerSettlement,
  computeDaysUntil,
  CONTRACT_STATUS_META,
  fromCents,
  toCents,
  type AdjustmentIndex,
  type ContractViewItem,
  type LeasesWorkspaceData,
} from "../domain";
import { LeaseDetailModal, type LeaseDetailTab } from "./LeaseDetailModal";

interface LeasesClientViewProps {
  data: LeasesWorkspaceData;
  canUseAi: boolean;
  initialContractId?: string;
  initialPropertyId?: string;
}

type LeasesTab = "contracts" | "collections" | "alerts";

export function LeasesClientView({
  data,
  canUseAi,
  initialContractId,
  initialPropertyId,
}: LeasesClientViewProps) {
  const router = useRouter();
  const toast = useToast();
  const todayIso = data.todayIso;

  const initialMatchedContract = useMemo(() => {
    if (initialContractId) {
      return data.contracts.find((c) => c.id === initialContractId) ?? null;
    }
    if (initialPropertyId) {
      return (
        data.contracts.find(
          (c) =>
            c.propertyId === initialPropertyId &&
            (c.status === "active" || c.status === "expiring")
        ) ??
        data.contracts.find((c) => c.propertyId === initialPropertyId) ??
        null
      );
    }
    return null;
  }, [data.contracts, initialContractId, initialPropertyId]);

  const [activeTab, setActiveTab] = useState<LeasesTab>("contracts");
  const [statusFilter, setStatusFilter] = useState<"active" | "all">("active");
  const [search, setSearch] = useState("");
  const [modalContractId, setModalContractId] = useState<string | null>(
    initialMatchedContract?.id ?? null
  );
  const [modalInitialTab, setModalInitialTab] =
    useState<LeaseDetailTab>("summary");
  const [error, setError] = useState<string | null>(null);
  const [lastPdfUrl, setLastPdfUrl] = useState<string | null>(null);
  const [openingPdfId, setOpeningPdfId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // Sub-modals operativos
  const [createOpen, setCreateOpen] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<ContractViewItem | null>(
    null
  );
  const [settlementTarget, setSettlementTarget] =
    useState<ContractViewItem | null>(null);
  const [surveyTarget, setSurveyTarget] = useState<ContractViewItem | null>(
    null
  );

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

  // Settlement modal state (preservando Horizonte 0 settledWorkOrderIds)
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

  // Survey state
  const [surveyPeriodLabel, setSurveyPeriodLabel] = useState(
    `Trimestre ${data.currentMonthIso}`
  );
  const [surveyScore, setSurveyScore] = useState(9);
  const [surveyFeedback, setSurveyFeedback] = useState("");

  const activeContracts = useMemo(
    () =>
      data.contracts.filter(
        (c) => c.status === "active" || c.status === "expiring"
      ),
    [data.contracts]
  );

  // Métricas limpias por moneda (Cobrado vs. Por cobrar sin mezclar monedas)
  const metrics = useMemo(() => {
    const collectedCents: Record<Currency, number> = { ARS: 0, USD: 0 };
    const pendingCents: Record<Currency, number> = { ARS: 0, USD: 0 };
    let paidCount = 0;
    let expiringCount = 0;

    for (const c of activeContracts) {
      if (c.status === "expiring") expiringCount += 1;
      const rentCents = toCents(c.monthlyRent);
      if (c.paidCurrentMonth) {
        paidCount += 1;
        collectedCents[c.currency] += rentCents;
      } else {
        pendingCents[c.currency] += rentCents;
      }
    }

    const collectionPct =
      activeContracts.length > 0
        ? Math.round((paidCount / activeContracts.length) * 100)
        : 0;

    return {
      activeCount: activeContracts.length,
      expiringCount,
      paidCount,
      unpaidCount: activeContracts.length - paidCount,
      collectionPct,
      ARS: {
        collected: fromCents(collectedCents.ARS),
        pending: fromCents(pendingCents.ARS),
        total: fromCents(collectedCents.ARS + pendingCents.ARS),
      },
      USD: {
        collected: fromCents(collectedCents.USD),
        pending: fromCents(pendingCents.USD),
        total: fromCents(collectedCents.USD + pendingCents.USD),
      },
    };
  }, [activeContracts]);

  // Alertas próximas (ajustes <= 45 días y vencimientos <= 90 días)
  const upcomingAlerts = useMemo(() => {
    const items: Array<{
      id: string;
      contract: ContractViewItem;
      title: string;
      subtitle: string;
      daysLeft: number;
      kind: "adjustment" | "expiration";
    }> = [];

    for (const c of activeContracts) {
      const adjDays = computeDaysUntil(c.nextAdjustmentDate, todayIso);
      if (adjDays !== null && adjDays <= 45) {
        items.push({
          id: `adj-${c.id}`,
          contract: c,
          title: `Ajuste ${c.adjustmentIndex} · ${c.propertyAddress ?? c.propertyTitle}`,
          subtitle: `Fecha: ${c.nextAdjustmentDate} · Inquilino: ${c.tenantName}`,
          daysLeft: adjDays,
          kind: "adjustment",
        });
      }

      const endDays = computeDaysUntil(c.endDate, todayIso);
      if (endDays !== null && endDays <= 90) {
        items.push({
          id: `end-${c.id}`,
          contract: c,
          title: `Vencimiento · ${c.propertyAddress ?? c.propertyTitle}`,
          subtitle: `Fin: ${c.endDate} · Inquilino: ${c.tenantName}`,
          daysLeft: endDays,
          kind: "expiration",
        });
      }
    }

    return items.sort((a, b) => a.daysLeft - b.daysLeft);
  }, [activeContracts, todayIso]);

  const filteredContracts = useMemo(() => {
    const q = normalizeSearchText(search);
    const pool = statusFilter === "active" ? activeContracts : data.contracts;
    if (!q) return pool;
    return pool.filter((c) => {
      const hay = normalizeSearchText(
        [
          c.propertyTitle,
          c.propertyAddress,
          c.tenantName,
          c.ownerName,
          c.adjustmentIndex,
          c.currency,
        ]
          .filter(Boolean)
          .join(" ")
      );
      return hay.includes(q);
    });
  }, [data.contracts, activeContracts, statusFilter, search]);

  const modalContract = useMemo(
    () =>
      modalContractId
        ? data.contracts.find((c) => c.id === modalContractId) ?? null
        : null,
    [data.contracts, modalContractId]
  );

  const settlementPreview = useMemo(() => {
    return calculateOwnerSettlement({
      rentAmount: Number(settlementRent) || 0,
      commissionPct: Number(settlementCommPct) || 0,
      deductionsAmount: Number(settlementDeductions) || 0,
    });
  }, [settlementRent, settlementCommPct, settlementDeductions]);

  function openContractDetail(
    contract: ContractViewItem,
    tab: LeaseDetailTab = "summary"
  ) {
    setModalInitialTab(tab);
    setModalContractId(contract.id);
  }

  async function handleOpenSettlementPdf(entryId: string) {
    if (openingPdfId) return;
    setOpeningPdfId(entryId);
    try {
      const res = await getSettlementPdfUrlAction(entryId);
      const safeUrl = sanitizeExternalHttpUrl(res.data?.url);
      if (!res.ok || !safeUrl) {
        toast.error(
          "No se pudo abrir el PDF",
          res.error ?? "Intenta nuevamente."
        );
        return;
      }
      window.open(safeUrl, "_blank", "noopener,noreferrer");
    } catch {
      toast.error("No se pudo abrir el PDF de liquidación.");
    } finally {
      setOpeningPdfId(null);
    }
  }

  function openSettlementForContract(contract: ContractViewItem) {
    setError(null);
    setSettlementTarget(contract);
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

      setCreateOpen(false);
      setMonthlyRent("");
      toast.success("Contrato creado", "Ya figura en tus alquileres vigentes.");
      setModalContractId(res.data.contractId);
      router.refresh();
    });
  }

  function handleApplyAdjustment(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isPending || !adjustTarget) return;
    const target = adjustTarget;
    setError(null);

    startTransition(async () => {
      const res = await applyContractAdjustmentAction({
        contractId: target.id,
        adjustmentPct: adjustPct,
        nextAdjustmentDate: nextAdjustDate || undefined,
      });
      if (!res.ok || !res.data) {
        setError(res.error ?? "No se pudo aplicar el ajuste.");
        return;
      }
      setAdjustTarget(null);
      toast.success(
        "Canon actualizado",
        `${formatMoney(res.data.previousRent, target.currency)} → ${formatMoney(
          res.data.newRent,
          target.currency
        )} (+${adjustPct}%)`
      );
      router.refresh();
    });
  }

  function handleRecordRentPaid(contract: ContractViewItem) {
    if (isPending) return;
    setError(null);
    startTransition(async () => {
      const res = await recordRentPaymentAction({
        contractId: contract.id,
        periodMonth: data.currentMonthIso,
        amount: contract.monthlyRent,
        paymentMethod: "Transferencia",
      });
      if (!res.ok) {
        toast.error(
          "No se pudo registrar el cobro",
          res.error ?? "Intenta nuevamente."
        );
        return;
      }
      toast.success(
        "Cobro registrado",
        `${contract.tenantName} · ${formatMoney(contract.monthlyRent, contract.currency)}`
      );
      router.refresh();
    });
  }

  function handleGenerateSettlement(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isPending || !settlementTarget) return;
    const target = settlementTarget;
    setError(null);
    setLastPdfUrl(null);

    startTransition(async () => {
      const res = await generateOwnerSettlementAction({
        contractId: target.id,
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

      setSettlementTarget(null);
      setLastPdfUrl(res.data.pdfSignedUrl);
      toast.success(
        "Liquidación PDF emitida",
        res.notice ??
          (res.data.whatsappSent
            ? "Guardada en archivo privado y enviada por WhatsApp."
            : "Guardada y lista para descargar.")
      );
      router.refresh();
    });
  }

  function handleRecordSurvey(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isPending || !surveyTarget) return;
    setError(null);

    startTransition(async () => {
      const res = await recordTenantSurveyAction({
        contractId: surveyTarget.id,
        periodLabel: surveyPeriodLabel,
        score: surveyScore,
        feedback: surveyFeedback,
      });

      if (!res.ok) {
        setError(res.error ?? "No se pudo guardar la encuesta.");
        return;
      }

      setSurveyTarget(null);
      setSurveyFeedback("");
      toast.success("Encuesta registrada", `Puntaje ${surveyScore}/10 guardado.`);
      router.refresh();
    });
  }

  return (
    <div className="space-y-5 pb-24 lg:pb-6">
      <PageHeader
        kicker={`Administración de alquileres · ${data.currentMonthIso}`}
        title="Alquileres"
        subtitle="Control claro de contratos vigentes, cobranza mensual por moneda, liquidaciones PDF y ajustes ICL/IPC."
        actions={
          <>
            {canUseAi ? (
              <Button
                variant="ai"
                onClick={() =>
                  openGestAiCopilot(
                    "Dame un resumen de contratos de alquiler vigentes, quién falta cobrar este mes y próximos ajustes ICL/IPC."
                  )
                }
              >
                <Sparkles className="h-3.5 w-3.5" />
                Gestionar alquileres con Gest AI
              </Button>
            ) : null}

            {data.canWriteLeases ? (
              <Button
                variant="primary"
                onClick={() => {
                  setError(null);
                  setCreateOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Nuevo contrato
              </Button>
            ) : null}
          </>
        }
      />

      {/* Acceso inmediato al último PDF recién emitido */}
      {sanitizeExternalHttpUrl(lastPdfUrl) ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
          <span>Liquidación PDF lista para descargar o compartir.</span>
          <div className="flex items-center gap-2">
            <a
              href={sanitizeExternalHttpUrl(lastPdfUrl)!}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-7 items-center gap-1 rounded-full bg-emerald-600 px-3 text-[11px] font-semibold text-white hover:bg-emerald-500 dark:bg-emerald-400 dark:text-[#090A0A]"
            >
              <FileText className="h-3.5 w-3.5" />
              Descargar PDF
            </a>
            <button
              type="button"
              onClick={() => setLastPdfUrl(null)}
              className="text-[11px] font-semibold opacity-75 hover:opacity-100"
            >
              Cerrar
            </button>
          </div>
        </div>
      ) : null}

      {/* Bloque superior limpio de métricas Gest v2 */}
      <SurfaceCard padding="md">
        <div className="grid gap-3 md:grid-cols-3">
          {/* KPI 1: Contratos vigentes */}
          <InsetTile padding="md" className="flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Contratos vigentes
              </span>
              <FileKey2 className="h-4 w-4 text-emerald-500" />
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
                {metrics.activeCount}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                {metrics.expiringCount > 0
                  ? `${metrics.expiringCount} por vencer · ${data.contracts.length} totales`
                  : `${data.contracts.length} contratos en historial`}
              </p>
            </div>
          </InsetTile>

          {/* KPI 2: Cobranza del mes (Cobrado vs Por cobrar por moneda) */}
          <InsetTile padding="md" className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Cobranza {data.currentMonthIso} ({metrics.paidCount}/
                {metrics.activeCount})
              </span>
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                {metrics.collectionPct}%
              </span>
            </div>

            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-track)]">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-300 dark:bg-emerald-400"
                style={{ width: `${metrics.collectionPct}%` }}
              />
            </div>

            <div className="space-y-1 font-mono text-[11px] tabular-nums">
              {metrics.ARS.total > 0 ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-emerald-600 dark:text-emerald-400">
                    Cobrado: {formatMoney(metrics.ARS.collected, "ARS")}
                  </span>
                  <span className="text-amber-700 dark:text-amber-300">
                    Falta: {formatMoney(metrics.ARS.pending, "ARS")}
                  </span>
                </div>
              ) : null}
              {metrics.USD.total > 0 ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-emerald-600 dark:text-emerald-400">
                    Cobrado: {formatMoney(metrics.USD.collected, "USD")}
                  </span>
                  <span className="text-amber-700 dark:text-amber-300">
                    Falta: {formatMoney(metrics.USD.pending, "USD")}
                  </span>
                </div>
              ) : null}
            </div>
          </InsetTile>

          {/* KPI 3: Alertas próximas */}
          <InsetTile padding="md" className="flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Aumentos y vencimientos
              </span>
              <CalendarClock className="h-4 w-4 text-amber-500" />
            </div>
            <div className="flex items-end justify-between gap-2">
              <div>
                <p className="font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
                  {upcomingAlerts.length}
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  Próximos ajustes (45d) y fines (90d)
                </p>
              </div>
              {upcomingAlerts.length > 0 && activeTab !== "alerts" ? (
                <button
                  type="button"
                  onClick={() => setActiveTab("alerts")}
                  className="text-xs font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                >
                  Revisar
                </button>
              ) : null}
            </div>
          </InsetTile>
        </div>
      </SurfaceCard>

      {/* Navegación por 3 pestañas claras + Buscador */}
      <SurfaceCard padding="sm" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Vistas de alquileres"
            className="flex w-full flex-wrap gap-1 rounded-2xl bg-[var(--bg-inset)] p-1 ring-1 ring-inset ring-[var(--border-subtle)] lg:w-auto"
          >
            {(
              [
                {
                  id: "contracts",
                  label: "Contratos vigentes",
                  count: activeContracts.length,
                },
                {
                  id: "collections",
                  label: "Cobros y liquidaciones del mes",
                  count: metrics.unpaidCount,
                },
                {
                  id: "alerts",
                  label: "Próximos aumentos y vencimientos",
                  count: upcomingAlerts.length,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all duration-150 lg:flex-none",
                  activeTab === tab.id
                    ? "bg-emerald-600 text-white shadow-[var(--accent-glow)] dark:bg-emerald-400 dark:text-[#090A0A]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums",
                    activeTab === tab.id
                      ? "bg-white/20 text-white dark:bg-black/15 dark:text-[#090A0A]"
                      : "bg-[var(--bg-surface)] text-[var(--text-muted)]"
                  )}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          <div className="flex w-full items-center gap-2 lg:w-auto">
            {activeTab === "contracts" ? (
              <select
                aria-label="Estado de contratos"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as "active" | "all")
                }
                className="h-9 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 text-xs font-medium text-[var(--text-primary)]"
              >
                <option value="active">Solo vigentes ({activeContracts.length})</option>
                <option value="all">Todos ({data.contracts.length})</option>
              </select>
            ) : null}

            <div className="relative flex-1 lg:w-72">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por dirección, inquilino o propietario..."
                className="h-9 w-full rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] pl-9 pr-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500/60 focus:outline-none"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--text-muted)]"
                >
                  <X className="h-3 w-3" />
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </SurfaceCard>

      {/* VISTA 1: CONTRATOS VIGENTES (Tarjetas amplias → clic abre LeaseDetailModal) */}
      {activeTab === "contracts" ? (
        filteredContracts.length === 0 ? (
          <EmptyState
            icon={<FileKey2 className="h-5 w-5" />}
            title={
              search
                ? "No encontramos contratos con esa búsqueda"
                : "Todavía no cargaste contratos de alquiler"
            }
            description={
              search
                ? "Prueba con otra dirección, inquilino o propietario."
                : "Crea tu primer contrato para controlar cobranzas mensuales, liquidaciones PDF y ajustes ICL/IPC."
            }
            action={
              search ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setSearch("")}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Limpiar búsqueda
                </Button>
              ) : data.canWriteLeases ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setCreateOpen(true)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Nuevo contrato
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="grid gap-3.5 md:grid-cols-2">
            {filteredContracts.map((contract) => {
              const stMeta = CONTRACT_STATUS_META[contract.status];
              const adjDays = computeDaysUntil(
                contract.nextAdjustmentDate,
                todayIso
              );

              return (
                <button
                  key={contract.id}
                  type="button"
                  onClick={() => openContractDetail(contract, "summary")}
                  className="group flex flex-col justify-between gap-3 rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-left transition-all duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]/45 active:scale-[0.99]"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                            stMeta.badgeClass
                          )}
                        >
                          {stMeta.label}
                        </span>
                        <Badge
                          variant={contract.paidCurrentMonth ? "emerald" : "amber"}
                          dot
                        >
                          {contract.paidCurrentMonth ? "Cobrado" : "Por cobrar"}
                        </Badge>
                        {contract.pendingOwnerMaintenanceTotal > 0 ? (
                          <Badge variant="amber">
                            Mant.{" "}
                            {formatMoney(
                              contract.pendingOwnerMaintenanceTotal,
                              contract.currency
                            )}
                          </Badge>
                        ) : null}
                      </div>

                      <p className="shrink-0 font-mono text-base font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatMoney(contract.monthlyRent, contract.currency)}
                      </p>
                    </div>

                    <div>
                      <h3 className="truncate text-sm font-semibold text-[var(--text-primary)] group-hover:text-emerald-600 dark:group-hover:text-emerald-400">
                        {contract.propertyTitle}
                      </h3>
                      {contract.propertyAddress ? (
                        <p className="mt-0.5 flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                          <MapPin className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                          <span className="truncate">
                            {contract.propertyAddress}
                          </span>
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                      <span className="flex items-center gap-1">
                        <User className="h-3 w-3 text-amber-500" />
                        {contract.tenantName}
                      </span>
                      {contract.ownerName ? (
                        <span className="flex items-center gap-1 text-[var(--text-muted)]">
                          <Building2 className="h-3 w-3 text-emerald-500" />
                          {contract.ownerName}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    <span>
                      {contract.startDate} → {contract.endDate}
                    </span>
                    <span
                      className={cn(
                        adjDays !== null && adjDays <= 20
                          ? "font-semibold text-amber-700 dark:text-amber-300"
                          : ""
                      )}
                    >
                      {contract.adjustmentIndex !== "NONE" &&
                      contract.nextAdjustmentDate
                        ? `Ajuste ${contract.adjustmentIndex}: ${contract.nextAdjustmentDate}`
                        : `Comisión ${contract.ownerCommissionPct}%`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )
      ) : null}

      {/* VISTA 2: COBROS Y LIQUIDACIONES DEL MES */}
      {activeTab === "collections" ? (
        <SurfaceCard padding="sm" className="space-y-2.5">
          {filteredContracts.filter(
            (c) => c.status === "active" || c.status === "expiring"
          ).length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--text-muted)]">
              No hay contratos vigentes para mostrar en este período.
            </p>
          ) : (
            filteredContracts
              .filter((c) => c.status === "active" || c.status === "expiring")
              .sort((a, b) => Number(a.paidCurrentMonth) - Number(b.paidCurrentMonth))
              .map((contract) => {
                const currentSettlement =
                  contract.settlements.find(
                    (s) => s.periodMonth?.slice(0, 7) === data.currentMonthIso
                  ) ?? null;

                return (
                  <InsetTile
                    key={contract.id}
                    padding="md"
                    className="flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openContractDetail(contract, "payments")}
                          className="truncate text-sm font-semibold text-[var(--text-primary)] hover:text-emerald-600 dark:hover:text-emerald-400"
                        >
                          {contract.propertyAddress ?? contract.propertyTitle}
                        </button>
                        <Badge
                          variant={
                            contract.paidCurrentMonth ? "emerald" : "amber"
                          }
                          dot
                        >
                          {contract.paidCurrentMonth
                            ? "Alquiler cobrado"
                            : "Cobro pendiente"}
                        </Badge>
                        {currentSettlement ? (
                          <Badge variant="emerald">Liquidación emitida</Badge>
                        ) : (
                          <Badge variant="neutral">Sin liquidar</Badge>
                        )}
                      </div>

                      <p className="text-xs text-[var(--text-secondary)]">
                        Inquilino: <strong>{contract.tenantName}</strong>
                        {contract.ownerName
                          ? ` · Propietario: ${contract.ownerName}`
                          : ""}
                        {" · "}
                        <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                          {formatMoney(contract.monthlyRent, contract.currency)}
                        </span>
                      </p>

                      {contract.pendingOwnerMaintenanceTotal > 0 ? (
                        <p className="flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                          <Wrench className="h-3 w-3" />
                          Descuento mantenimiento pendiente:{" "}
                          <span className="font-mono tabular-nums">
                            {formatMoney(
                              contract.pendingOwnerMaintenanceTotal,
                              contract.currency
                            )}
                          </span>
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!contract.paidCurrentMonth &&
                      data.canWriteLeases &&
                      data.canWriteBilling ? (
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={isPending}
                          onClick={() => handleRecordRentPaid(contract)}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Cobrar mes
                        </Button>
                      ) : null}

                      {currentSettlement?.hasPdf ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={openingPdfId !== null}
                          onClick={() =>
                            void handleOpenSettlementPdf(currentSettlement.id)
                          }
                        >
                          {openingPdfId === currentSettlement.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <FileText className="h-3.5 w-3.5 text-emerald-500" />
                          )}
                          Descargar PDF
                        </Button>
                      ) : data.canWriteLeases && data.canWriteBilling ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={isPending}
                          onClick={() => openSettlementForContract(contract)}
                        >
                          <Wallet className="h-3.5 w-3.5 text-emerald-500" />
                          Liquidar PDF
                        </Button>
                      ) : null}

                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openContractDetail(contract, "payments")}
                      >
                        Detalle
                      </Button>
                    </div>
                  </InsetTile>
                );
              })
          )}
        </SurfaceCard>
      ) : null}

      {/* VISTA 3: PRÓXIMOS AUMENTOS Y VENCIMIENTOS */}
      {activeTab === "alerts" ? (
        upcomingAlerts.length === 0 ? (
          <EmptyState
            icon={<CalendarClock className="h-5 w-5" />}
            title="Sin vencimientos ni aumentos urgentes"
            description="No hay contratos con ajustes ICL/IPC en los próximos 45 días ni vencimientos en los próximos 90 días."
          />
        ) : (
          <SurfaceCard padding="sm" className="space-y-2.5">
            {upcomingAlerts.map((alert) => {
              const isUrgent = alert.daysLeft <= 15;
              return (
                <InsetTile
                  key={alert.id}
                  padding="md"
                  className="flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={
                          isUrgent
                            ? "danger"
                            : alert.kind === "adjustment"
                              ? "amber"
                              : "neutral"
                        }
                        dot
                      >
                        {alert.daysLeft < 0
                          ? `Hace ${Math.abs(alert.daysLeft)} días`
                          : alert.daysLeft === 0
                            ? "Hoy"
                            : `En ${alert.daysLeft} días`}
                      </Badge>
                      <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {alert.title}
                      </p>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {alert.subtitle}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {alert.kind === "adjustment" && data.canWriteLeases ? (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          setError(null);
                          setAdjustTarget(alert.contract);
                          setAdjustPct("12");
                          setNextAdjustDate("");
                        }}
                      >
                        <Percent className="h-3.5 w-3.5" />
                        Aplicar ajuste
                      </Button>
                    ) : null}
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        openContractDetail(
                          alert.contract,
                          alert.kind === "adjustment"
                            ? "adjustments"
                            : "summary"
                        )
                      }
                    >
                      Abrir contrato
                    </Button>
                  </div>
                </InsetTile>
              );
            })}
          </SurfaceCard>
        )
      ) : null}

      {/* Ventana Modal dedicada del Contrato */}
      <LeaseDetailModal
        key={`${modalContract?.id ?? "closed"}-${modalInitialTab}`}
        contract={modalContract}
        open={Boolean(modalContract)}
        initialTab={modalInitialTab}
        todayIso={todayIso}
        currentMonthIso={data.currentMonthIso}
        canWriteLeases={data.canWriteLeases}
        canWriteBilling={data.canWriteBilling}
        isPending={isPending}
        openingPdfId={openingPdfId}
        onClose={() => setModalContractId(null)}
        onRecordRentPaid={handleRecordRentPaid}
        onOpenSettlement={openSettlementForContract}
        onOpenAdjustment={(c) => {
          setError(null);
          setAdjustTarget(c);
          setAdjustPct("12");
          setNextAdjustDate("");
        }}
        onOpenSurvey={(c) => {
          setError(null);
          setSurveyTarget(c);
          setSurveyPeriodLabel(`Trimestre ${data.currentMonthIso}`);
          setSurveyScore(9);
          setSurveyFeedback("");
        }}
        onOpenSettlementPdf={(id) => void handleOpenSettlementPdf(id)}
      />

      {/* Modal: Nuevo contrato */}
      <Modal
        open={createOpen}
        onClose={() => {
          setError(null);
          setCreateOpen(false);
        }}
        title="Nuevo contrato de alquiler"
        subtitle="Sincroniza automáticamente el estado de la propiedad y programa la encuesta trimestral."
        maxWidth="lg"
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

          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Propiedad *
            </label>
            <select
              required
              value={propertyId}
              onChange={(e) => {
                const nextPropId = e.target.value;
                setPropertyId(nextPropId);
                const found = data.properties.find((p) => p.id === nextPropId);
                if (found?.ownerContactId) {
                  setOwnerContactId(found.ownerContactId);
                }
              }}
              className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 text-xs text-[var(--text-primary)]"
            >
              <option value="">Seleccionar propiedad...</option>
              {data.properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Inquilino *
              </label>
              <select
                required
                value={tenantContactId}
                onChange={(e) => setTenantContactId(e.target.value)}
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 text-xs text-[var(--text-primary)]"
              >
                <option value="">Seleccionar inquilino...</option>
                {data.contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Propietario
              </label>
              <select
                value={ownerContactId}
                onChange={(e) => setOwnerContactId(e.target.value)}
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 text-xs text-[var(--text-primary)]"
              >
                <option value="">Opcional</option>
                {data.contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Canon mensual *
              </label>
              <input
                type="number"
                required
                min={1}
                step="0.01"
                value={monthlyRent}
                onChange={(e) => setMonthlyRent(e.target.value)}
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 font-mono text-sm tabular-nums text-[var(--text-primary)]"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Moneda
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as Currency)}
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 text-xs text-[var(--text-primary)]"
              >
                <option value="ARS">ARS</option>
                <option value="USD">USD</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Comisión (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={commissionPct}
                onChange={(e) => setCommissionPct(e.target.value)}
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 font-mono text-sm tabular-nums text-[var(--text-primary)]"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Inicio *
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 font-mono text-xs text-[var(--text-primary)]"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Fin *
              </label>
              <input
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 font-mono text-xs text-[var(--text-primary)]"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Día de vencimiento
              </label>
              <input
                type="number"
                min={1}
                max={28}
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 font-mono text-sm tabular-nums text-[var(--text-primary)]"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Índice de ajuste
              </label>
              <select
                value={adjustmentIndex}
                onChange={(e) =>
                  setAdjustmentIndex(e.target.value as AdjustmentIndex)
                }
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 text-xs text-[var(--text-primary)]"
              >
                <option value="ICL">ICL (manual)</option>
                <option value="IPC">IPC (manual)</option>
                <option value="FIXED">Fijo (%)</option>
                <option value="NONE">Sin ajuste</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Cada cuántos meses ajusta
              </label>
              <input
                type="number"
                min={1}
                max={24}
                disabled={adjustmentIndex === "NONE"}
                value={adjustmentFreq}
                onChange={(e) => setAdjustmentFreq(e.target.value)}
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 font-mono text-sm tabular-nums text-[var(--text-primary)] disabled:opacity-50"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              disabled={isPending}
              onClick={() => setCreateOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              isPending={isPending}
              pendingLabel="Guardando..."
            >
              Crear contrato
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Aplicar ajuste manual ICL/IPC */}
      <Modal
        open={Boolean(adjustTarget)}
        onClose={() => {
          setError(null);
          setAdjustTarget(null);
        }}
        title="Aplicar ajuste manual de alquiler"
        subtitle={
          adjustTarget
            ? `${adjustTarget.propertyTitle} · Índice ${adjustTarget.adjustmentIndex}`
            : undefined
        }
        maxWidth="md"
        preventClose={isPending}
      >
        {adjustTarget ? (
          <form onSubmit={handleApplyAdjustment} className="space-y-4">
            {error ? (
              <InlineAlert
                variant="error"
                message={error}
                onDismiss={() => setError(null)}
              />
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Porcentaje oficial (%)
                </label>
                <input
                  type="number"
                  required
                  step="0.01"
                  value={adjustPct}
                  onChange={(e) => setAdjustPct(e.target.value)}
                  className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 font-mono text-sm tabular-nums text-[var(--text-primary)]"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Próximo ajuste (opcional)
                </label>
                <input
                  type="date"
                  value={nextAdjustDate}
                  onChange={(e) => setNextAdjustDate(e.target.value)}
                  className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 font-mono text-xs text-[var(--text-primary)]"
                />
              </div>
            </div>

            <InsetTile padding="md" className="text-xs">
              <p className="text-[var(--text-secondary)]">
                Canon actual:{" "}
                <strong className="font-mono tabular-nums text-[var(--text-primary)]">
                  {formatMoney(adjustTarget.monthlyRent, adjustTarget.currency)}
                </strong>
              </p>
              <p className="mt-1 text-emerald-600 dark:text-emerald-400">
                Nuevo canon calculado:{" "}
                <strong className="font-mono text-sm tabular-nums">
                  {formatMoney(
                    calculateAdjustedRent(
                      adjustTarget.monthlyRent,
                      Number(adjustPct) || 0
                    ),
                    adjustTarget.currency
                  )}
                </strong>
              </p>
            </InsetTile>

            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                disabled={isPending}
                onClick={() => setAdjustTarget(null)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                variant="primary"
                isPending={isPending}
                pendingLabel="Aplicando..."
              >
                Confirmar ajuste
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Modal: Liquidación mensual al propietario (PDF + WhatsApp + Horizonte 0) */}
      <Modal
        open={Boolean(settlementTarget)}
        onClose={() => {
          setError(null);
          setSettlementTarget(null);
        }}
        title="Liquidación mensual al propietario"
        subtitle={
          settlementTarget
            ? `${settlementTarget.propertyTitle} · ${settlementTarget.ownerName ?? "Propietario"}`
            : undefined
        }
        maxWidth="lg"
        preventClose={isPending}
      >
        {settlementTarget ? (
          <form onSubmit={handleGenerateSettlement} className="space-y-4">
            {error ? (
              <InlineAlert
                variant="error"
                message={error}
                onDismiss={() => setError(null)}
              />
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Período (AAAA-MM)
                </label>
                <input
                  type="month"
                  required
                  value={settlementPeriod}
                  onChange={(e) => setSettlementPeriod(e.target.value)}
                  className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 font-mono text-xs text-[var(--text-primary)]"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Alquiler bruto ({settlementTarget.currency})
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  step="0.01"
                  value={settlementRent}
                  onChange={(e) => setSettlementRent(e.target.value)}
                  className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 font-mono text-sm tabular-nums text-[var(--text-primary)]"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Comisión inmobiliaria (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={settlementCommPct}
                  onChange={(e) => setSettlementCommPct(e.target.value)}
                  className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 font-mono text-sm tabular-nums text-[var(--text-primary)]"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Gastos / Mantenimiento a descontar ({settlementTarget.currency})
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={settlementDeductions}
                  onChange={(e) => setSettlementDeductions(e.target.value)}
                  className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 font-mono text-sm tabular-nums text-[var(--text-primary)]"
                />
                {settlementWorkOrderIds.length > 0 ? (
                  <p className="text-[10px] text-[var(--text-muted)]">
                    Incluye {settlementWorkOrderIds.length} orden(es) de
                    mantenimiento en {settlementTarget.currency} sin liquidar
                    (se marcarán como liquidadas automáticamente).
                  </p>
                ) : null}
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Detalle de descuentos (opcional)
              </label>
              <input
                type="text"
                value={settlementNote}
                onChange={(e) => setSettlementNote(e.target.value)}
                placeholder="Ej. Reparación de plomería y expensas extraordinarias"
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 text-xs text-[var(--text-primary)]"
              />
            </div>

            {/* Desglose en vivo: Alquiler - Comisión - Gastos = Neto */}
            <InsetTile padding="md" className="space-y-1.5 font-mono text-xs tabular-nums">
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Alquiler bruto:</span>
                <span>
                  {formatMoney(
                    settlementPreview.grossRent,
                    settlementTarget.currency
                  )}
                </span>
              </div>
              <div className="flex justify-between text-amber-700 dark:text-amber-300">
                <span>Comisión ({settlementCommPct}%):</span>
                <span>
                  -
                  {formatMoney(
                    settlementPreview.commissionAmount,
                    settlementTarget.currency
                  )}
                </span>
              </div>
              <div className="flex justify-between text-amber-700 dark:text-amber-300">
                <span>Gastos / Mantenimiento:</span>
                <span>
                  -
                  {formatMoney(
                    settlementPreview.deductionsAmount,
                    settlementTarget.currency
                  )}
                </span>
              </div>
              <div className="flex justify-between border-t border-[var(--border-subtle)] pt-1.5 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                <span>Neto a transferir al propietario:</span>
                <span>
                  {formatMoney(
                    settlementPreview.netOwnerAmount,
                    settlementTarget.currency
                  )}
                </span>
              </div>
            </InsetTile>

            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={settlementSendWa}
                onChange={(e) => setSettlementSendWa(e.target.checked)}
                className="h-4 w-4 rounded accent-emerald-500"
              />
              Enviar comprobante PDF por WhatsApp al propietario
              {!data.zernioConfigured ? (
                <span className="text-[10px] text-amber-600 dark:text-amber-400">
                  (se guardará el PDF; envío WA requiere canal conectado)
                </span>
              ) : null}
            </label>

            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                disabled={isPending}
                onClick={() => setSettlementTarget(null)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                variant="primary"
                isPending={isPending}
                pendingLabel="Generando PDF..."
              >
                <FileText className="h-3.5 w-3.5" />
                Emitir liquidación PDF
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Modal: Registrar encuesta trimestral */}
      <Modal
        open={Boolean(surveyTarget)}
        onClose={() => {
          setError(null);
          setSurveyTarget(null);
        }}
        title="Registrar encuesta trimestral"
        subtitle={
          surveyTarget
            ? `Inquilino: ${surveyTarget.tenantName} · ${surveyTarget.propertyTitle}`
            : undefined
        }
        maxWidth="md"
        preventClose={isPending}
      >
        {surveyTarget ? (
          <form onSubmit={handleRecordSurvey} className="space-y-4">
            {error ? (
              <InlineAlert
                variant="error"
                message={error}
                onDismiss={() => setError(null)}
              />
            ) : null}

            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Período
              </label>
              <input
                type="text"
                required
                value={surveyPeriodLabel}
                onChange={(e) => setSurveyPeriodLabel(e.target.value)}
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 text-xs text-[var(--text-primary)]"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Conformidad (1 al 10)
              </label>
              <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-10">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setSurveyScore(n)}
                    className={cn(
                      "h-9 rounded-xl font-mono text-xs font-semibold tabular-nums transition-colors",
                      surveyScore === n
                        ? "bg-emerald-600 text-white dark:bg-emerald-400 dark:text-[#090A0A]"
                        : "border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)]"
                    )}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Comentarios del inquilino
              </label>
              <textarea
                rows={3}
                value={surveyFeedback}
                onChange={(e) => setSurveyFeedback(e.target.value)}
                placeholder="Cómo se siente con la propiedad y la atención de la inmobiliaria..."
                className="w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] p-3 text-xs text-[var(--text-primary)]"
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                disabled={isPending}
                onClick={() => setSurveyTarget(null)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                variant="primary"
                isPending={isPending}
                pendingLabel="Guardando..."
              >
                Guardar encuesta
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
