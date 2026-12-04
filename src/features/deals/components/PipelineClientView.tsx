"use client";

import { useMemo, useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Edit3,
  Inbox,
  MessageSquare,
  Plus,
  Search,
  Sparkles,
  Trash2,
  User,
  UserCheck,
} from "lucide-react";
import type { DealStage } from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { openGestAiCopilot } from "@/shared/lib/copilot-events";
import {
  formatDateTimeInTimezone,
  shiftIsoDateDays,
} from "@/shared/lib/dates";
import { formatMoney } from "@/shared/lib/format";
import { ConfirmDialog, InlineAlert } from "@/shared/ui";
import {
  assignDealAgentAction,
  deleteDealAction,
  moveDealStageAction,
} from "../actions";
import {
  computePipelineValueByCurrency,
  DEAL_STAGE_COLUMNS,
  DEAL_STATUS_LABELS,
  matchesPipelineDateFilter,
  type DealCardItem,
  type PipelineDateRange,
  type PipelineWorkspaceData,
} from "../domain";
import { DealFormModal } from "./DealFormModal";

interface PipelineClientViewProps {
  data: PipelineWorkspaceData;
  canUseAi: boolean;
}

type OptimisticAction =
  | { type: "move"; dealId: string; stage: DealStage }
  | {
      type: "assign";
      dealId: string;
      assignedTo: string | null;
      assignedAgentName: string | null;
    }
  | { type: "delete"; dealId: string };

export function PipelineClientView({
  data,
  canUseAi,
}: PipelineClientViewProps) {
  const router = useRouter();
  const [deals, applyDealsOptimistic] = useOptimistic(
    data.deals,
    (current: DealCardItem[], action: OptimisticAction): DealCardItem[] => {
      if (action.type === "move") {
        return current.map((d) =>
          d.id === action.dealId
            ? {
                ...d,
                stage: action.stage,
                stageChangedAt: new Date().toISOString(),
              }
            : d
        );
      }
      if (action.type === "assign") {
        return current.map((d) =>
          d.id === action.dealId
            ? {
                ...d,
                assignedTo: action.assignedTo,
                assignedAgentName: action.assignedAgentName,
              }
            : d
        );
      }
      return current.filter((d) => d.id !== action.dealId);
    }
  );

  // Day-by-day default per BRIEF.md using organization's real timezone (`data.todayIso`)
  const [dateRange, setDateRange] = useState<PipelineDateRange>("day");
  const [selectedDate, setSelectedDate] = useState<string>(data.todayIso);
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);
  const [agentFilter, setAgentFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [draggedDealId, setDraggedDealId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<DealStage | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDeal, setEditingDeal] = useState<DealCardItem | null>(null);
  const [confirmDeleteDeal, setConfirmDeleteDeal] =
    useState<DealCardItem | null>(null);
  const [modalDefaultStage, setModalDefaultStage] =
    useState<DealStage>("ai_qualified");
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [isMutating, startTransition] = useTransition();

  const unassignedTotal = useMemo(
    () => deals.filter((d) => !d.assignedTo).length,
    [deals]
  );

  const filteredDeals = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deals.filter((deal) => {
      if (
        !matchesPipelineDateFilter(
          deal,
          dateRange,
          selectedDate,
          data.organizationTimezone
        )
      ) {
        return false;
      }
      if (onlyUnassigned && deal.assignedTo !== null) {
        return false;
      }
      if (agentFilter !== "all" && deal.assignedTo !== agentFilter) {
        return false;
      }
      if (q) {
        const haystack = [
          deal.title,
          deal.contactName,
          deal.propertyTitle,
          deal.propertyCode,
          deal.nextStep,
          deal.lastStatusNote,
          deal.assignedAgentName,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    deals,
    dateRange,
    selectedDate,
    data.organizationTimezone,
    onlyUnassigned,
    agentFilter,
    search,
  ]);

  const valuesByCurrency = useMemo(
    () => computePipelineValueByCurrency(filteredDeals),
    [filteredDeals]
  );

  function toggleExpanded(dealId: string) {
    setExpandedIds((prev) => ({ ...prev, [dealId]: !prev[dealId] }));
  }

  function handleMoveStage(dealId: string, nextStage: DealStage) {
    const target = deals.find((d) => d.id === dealId);
    if (!target || target.stage === nextStage) return;

    setFeedbackError(null);
    startTransition(async () => {
      applyDealsOptimistic({ type: "move", dealId, stage: nextStage });
      const res = await moveDealStageAction({ dealId, stage: nextStage });
      if (!res.ok) {
        setFeedbackError(res.error ?? "No se pudo mover la oportunidad.");
      }
      router.refresh();
    });
  }

  function handleAssignAgent(dealId: string, assignedTo: string) {
    const nextId = assignedTo || null;
    const nextName = nextId
      ? data.agents.find((a) => a.id === nextId)?.label ?? null
      : null;

    setFeedbackError(null);
    startTransition(async () => {
      applyDealsOptimistic({
        type: "assign",
        dealId,
        assignedTo: nextId,
        assignedAgentName: nextName,
      });
      const res = await assignDealAgentAction({ dealId, assignedTo: nextId });
      if (!res.ok) {
        setFeedbackError(res.error ?? "No se pudo reasignar la oportunidad.");
      }
      router.refresh();
    });
  }

  function executeDelete() {
    if (!confirmDeleteDeal || !data.canWrite || isMutating) return;
    const target = confirmDeleteDeal;

    setFeedbackError(null);
    startTransition(async () => {
      applyDealsOptimistic({ type: "delete", dealId: target.id });
      const res = await deleteDealAction(target.id);
      if (!res.ok) {
        setFeedbackError(res.error ?? "No se pudo eliminar la oportunidad.");
        return;
      }
      setConfirmDeleteDeal(null);
      router.refresh();
    });
  }

  function openNewModal(stage: DealStage = "ai_qualified") {
    setEditingDeal(null);
    setModalDefaultStage(stage);
    setModalOpen(true);
  }

  function openEditModal(deal: DealCardItem) {
    setEditingDeal(deal);
    setModalDefaultStage(deal.stage);
    setModalOpen(true);
  }

  function handleAnalyzePipelineWithAi() {
    openGestAiCopilot(
      `Analiza el estado de mi embudo comercial (${filteredDeals.length} oportunidades visibles, ${unassignedTotal} sin asignar) y sugiéreme los próximos pasos prioritarios.`
    );
  }

  function handleAnalyzeDealWithAi(deal: DealCardItem) {
    const contextParts = [
      `Analiza la oportunidad "${deal.title}"`,
      deal.contactName ? `del contacto ${deal.contactName}` : null,
      deal.propertyTitle ? `por la propiedad ${deal.propertyTitle}` : null,
      `en etapa "${
        DEAL_STAGE_COLUMNS.find((c) => c.key === deal.stage)?.label ??
        deal.stage
      }"`,
      deal.nextStep ? `(próximo paso actual: ${deal.nextStep})` : null,
      "y propón un resumen ejecutivo y el siguiente hito en agenda.",
    ]
      .filter(Boolean)
      .join(" ");
    openGestAiCopilot(contextParts);
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            Mi embudo
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Tablero Kanban de 5 etapas con regla híbrida de asignación y análisis
            asistido por Gest AI.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canUseAi ? (
            <button
              type="button"
              onClick={handleAnalyzePipelineWithAi}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300 dark:hover:bg-emerald-400/20"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Analizar con Gest AI
            </button>
          ) : null}

          {data.canWrite ? (
            <button
              type="button"
              onClick={() => openNewModal("ai_qualified")}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
            >
              <Plus className="h-4 w-4" />
              Nueva oportunidad
            </button>
          ) : null}
        </div>
      </header>

      {/* Summary & Filters Toolbar */}
      <section className="rounded-3xl border border-zinc-200/70 bg-white p-4 dark:border-white/[0.06] dark:bg-[#111313]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Date Range Filter (Day-by-day default) */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full border border-zinc-200/80 bg-[#F7F9F8] p-1 dark:border-white/[0.08] dark:bg-[#090A0A]">
              {(
                [
                  { id: "day", label: "Día" },
                  { id: "week", label: "7 días" },
                  { id: "month", label: "Mes" },
                  { id: "all", label: "Todo" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDateRange(opt.id)}
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-medium transition-colors",
                    dateRange === opt.id
                      ? "bg-emerald-500 text-zinc-950"
                      : "text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {dateRange !== "all" ? (
              <div className="flex items-center gap-1 rounded-full border border-zinc-200/80 bg-[#F7F9F8] px-1.5 py-1 dark:border-white/[0.08] dark:bg-[#090A0A]">
                <button
                  type="button"
                  aria-label="Día anterior"
                  onClick={() =>
                    setSelectedDate((d) => shiftIsoDateDays(d, -1))
                  }
                  className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/[0.08] dark:hover:text-zinc-100"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <input
                  type="date"
                  aria-label="Fecha seleccionada"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="bg-transparent px-1 font-mono text-xs text-zinc-800 focus:outline-none dark:text-zinc-200"
                />
                <button
                  type="button"
                  aria-label="Día siguiente"
                  onClick={() =>
                    setSelectedDate((d) => shiftIsoDateDays(d, 1))
                  }
                  className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/[0.08] dark:hover:text-zinc-100"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDate(data.todayIso)}
                  className="rounded-full px-2 py-0.5 text-[11px] font-medium text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400"
                >
                  Hoy
                </button>
              </div>
            ) : null}
          </div>

          {/* Search, Unassigned Queue & Agent Filter */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setOnlyUnassigned((prev) => !prev);
                if (!onlyUnassigned) setAgentFilter("all");
              }}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors",
                onlyUnassigned
                  ? "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:border-amber-400/40 dark:bg-amber-400/15 dark:text-amber-300"
                  : "border-zinc-200/80 bg-[#F7F9F8] text-zinc-700 hover:border-amber-500/30 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-300"
              )}
            >
              <Inbox className="h-3.5 w-3.5" />
              Sin asignar
              <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                {unassignedTotal}
              </span>
            </button>

            <select
              aria-label="Filtrar por agente"
              value={agentFilter}
              onChange={(e) => {
                setAgentFilter(e.target.value);
                if (e.target.value !== "all") setOnlyUnassigned(false);
              }}
              className="h-9 rounded-full border border-zinc-200/80 bg-[#F7F9F8] px-3 text-xs text-zinc-700 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-200"
            >
              <option value="all">Todos los agentes</option>
              {data.agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>

            <div className="relative w-full sm:w-auto">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar lead o propiedad..."
                className="h-9 w-full rounded-full border border-zinc-200/80 bg-[#F7F9F8] pl-8 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-500/60 focus:outline-none sm:w-56 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
          </div>
        </div>

        {/* Metrics strip */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/60 pt-3 text-xs text-zinc-500 dark:border-white/[0.06] dark:text-zinc-400">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              Mostrando{" "}
              <strong className="font-mono text-zinc-900 dark:text-zinc-100">
                {filteredDeals.length}
              </strong>{" "}
              de{" "}
              <strong className="font-mono text-zinc-900 dark:text-zinc-100">
                {deals.length}
              </strong>{" "}
              oportunidades
            </span>
            {dateRange === "day" && deals.length > 0 && filteredDeals.length === 0 ? (
              <button
                type="button"
                onClick={() => setDateRange("all")}
                className="font-medium text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
              >
                Ver todas las fechas ({deals.length})
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
            {valuesByCurrency.USD > 0 ? (
              <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-emerald-700 dark:text-emerald-300">
                Cartera USD: {formatMoney(valuesByCurrency.USD, "USD")}
              </span>
            ) : null}
            {valuesByCurrency.ARS > 0 ? (
              <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-zinc-700 dark:bg-white/[0.06] dark:text-zinc-300">
                Cartera ARS: {formatMoney(valuesByCurrency.ARS, "ARS")}
              </span>
            ) : null}
          </div>
        </div>

        {feedbackError ? (
          <InlineAlert
            variant="error"
            message={feedbackError}
            onDismiss={() => setFeedbackError(null)}
            className="mt-3"
          />
        ) : null}
      </section>

      {/* 5-Column Kanban Board */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {DEAL_STAGE_COLUMNS.map((column) => {
          const columnDeals = filteredDeals.filter(
            (deal) => deal.stage === column.key
          );
          const isDropTarget = dragOverStage === column.key;

          return (
            <section
              key={column.key}
              onDragOver={(e) => {
                if (!data.canWrite) return;
                e.preventDefault();
                setDragOverStage(column.key);
              }}
              onDragLeave={() => {
                if (dragOverStage === column.key) setDragOverStage(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (!data.canWrite) return;
                const droppedId =
                  e.dataTransfer.getData("text/plain") || draggedDealId;
                setDragOverStage(null);
                setDraggedDealId(null);
                if (droppedId) {
                  handleMoveStage(droppedId, column.key);
                }
              }}
              className={cn(
                "flex min-h-[420px] flex-col rounded-3xl border bg-white p-3.5 transition-colors dark:bg-[#111313]",
                isDropTarget
                  ? "border-emerald-500/60 bg-emerald-500/[0.04] dark:border-emerald-400/60 dark:bg-emerald-400/[0.05]"
                  : "border-zinc-200/70 dark:border-white/[0.06]"
              )}
            >
              {/* Column header */}
              <div className="mb-3 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn("h-2 w-2 shrink-0 rounded-full", column.dotClass)}
                    />
                    <h2 className="truncate text-xs font-semibold text-zinc-950 dark:text-zinc-100">
                      {column.label}
                    </h2>
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                    {column.description}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <span className="rounded-full border border-zinc-200/80 bg-[#F7F9F8] px-2 py-0.5 font-mono text-[11px] font-semibold text-zinc-700 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-300">
                    {columnDeals.length}
                  </span>
                  {data.canWrite ? (
                    <button
                      type="button"
                      onClick={() => openNewModal(column.key)}
                      aria-label={`Crear oportunidad en ${column.label}`}
                      className="flex h-6 w-6 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-emerald-500/15 hover:text-emerald-600 dark:hover:text-emerald-400"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Cards */}
              <div className="flex-1 space-y-2.5">
                {columnDeals.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-zinc-200/80 bg-[#F7F9F8]/60 px-3 py-8 text-center text-[11px] text-zinc-500 dark:border-white/[0.07] dark:bg-[#090A0A]/40 dark:text-zinc-400">
                    Sin oportunidades en esta etapa.
                  </div>
                ) : (
                  columnDeals.map((deal) => {
                    const isExpanded = Boolean(expandedIds[deal.id]);
                    const chatHref = deal.conversationId
                      ? `/chat?conversationId=${deal.conversationId}`
                      : deal.contactId
                        ? `/chat?contactId=${deal.contactId}`
                        : "/chat";

                    return (
                      <article
                        key={deal.id}
                        draggable={data.canWrite}
                        onDragStart={(e) => {
                          if (!data.canWrite) return;
                          setDraggedDealId(deal.id);
                          e.dataTransfer.setData("text/plain", deal.id);
                        }}
                        onDragEnd={() => {
                          setDraggedDealId(null);
                          setDragOverStage(null);
                        }}
                        className="rounded-2xl border border-zinc-200/80 bg-[#F7F9F8]/80 p-3 transition-all hover:border-emerald-500/40 hover:bg-white dark:border-white/[0.07] dark:bg-[#090A0A]/80 dark:hover:border-emerald-400/35 dark:hover:bg-[#151818]"
                      >
                        {/* Top row */}
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => toggleExpanded(deal.id)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <h3 className="break-words text-xs font-semibold leading-snug text-zinc-950 dark:text-zinc-100">
                              {deal.title}
                            </h3>
                          </button>

                          <button
                            type="button"
                            onClick={() => toggleExpanded(deal.id)}
                            aria-label={
                              isExpanded
                                ? "Contraer detalle"
                                : "Expandir detalle"
                            }
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700 dark:hover:bg-white/[0.08] dark:hover:text-zinc-200"
                          >
                            {isExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>

                        {/* Compact meta */}
                        <div className="mt-2 space-y-1 text-[11px] text-zinc-600 dark:text-zinc-400">
                          {deal.contactName ? (
                            <div className="flex items-center gap-1.5 truncate">
                              <User className="h-3 w-3 shrink-0 text-zinc-400" />
                              <span className="truncate">{deal.contactName}</span>
                            </div>
                          ) : null}

                          {deal.propertyTitle ? (
                            <div className="flex items-center gap-1.5 truncate">
                              <Building2 className="h-3 w-3 shrink-0 text-emerald-500 dark:text-emerald-400" />
                              <span className="truncate">
                                {deal.propertyCode
                                  ? `[${deal.propertyCode}] `
                                  : ""}
                                {deal.propertyTitle}
                              </span>
                            </div>
                          ) : null}
                        </div>

                        {/* Value & Assignee pills */}
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5">
                          {deal.estimatedValue !== null ? (
                            <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300">
                              {formatMoney(deal.estimatedValue, deal.currency)}
                            </span>
                          ) : (
                            <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
                              {DEAL_STATUS_LABELS[deal.status]}
                            </span>
                          )}

                          {deal.assignedAgentName ? (
                            <span className="inline-flex max-w-[130px] items-center gap-1 truncate rounded-full border border-zinc-200/80 bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-700 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-300">
                              <UserCheck className="h-2.5 w-2.5 shrink-0 text-emerald-500" />
                              <span className="truncate">
                                {deal.assignedAgentName}
                              </span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/12 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:border-amber-400/35 dark:bg-amber-400/12 dark:text-amber-300">
                              Sin asignar
                            </span>
                          )}
                        </div>

                        {/* Expanded Detail per BRIEF.md */}
                        {isExpanded ? (
                          <div className="mt-3 space-y-2.5 border-t border-zinc-200/70 pt-3 text-[11px] dark:border-white/[0.07]">
                            <div>
                              <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                                Próximo paso:
                              </span>
                              <p className="mt-0.5 break-words text-zinc-600 dark:text-zinc-400">
                                {deal.nextStep || "Sin próximo paso definido."}
                              </p>
                            </div>

                            <div>
                              <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                                Último estado:
                              </span>
                              <p className="mt-0.5 break-words text-zinc-600 dark:text-zinc-400">
                                {deal.lastStatusNote ||
                                  `Actualizado el ${formatDateTimeInTimezone(
                                    deal.stageChangedAt,
                                    data.organizationTimezone
                                  )}`}
                              </p>
                            </div>

                            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.06] p-2.5 dark:border-emerald-400/20 dark:bg-emerald-400/[0.06]">
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
                                  <Sparkles className="h-3 w-3" />
                                  Resumen por Gest AI
                                </span>
                                {canUseAi ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleAnalyzeDealWithAi(deal)
                                    }
                                    className="text-[10px] font-semibold text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-300"
                                  >
                                    Analizar
                                  </button>
                                ) : null}
                              </div>
                              <p className="mt-1 break-words text-zinc-600 dark:text-zinc-300">
                                {deal.aiSummary ||
                                  "Todavía no hay resumen IA guardado."}
                              </p>
                            </div>

                            {/* Quick Stage Move & Agent Reassign */}
                            {data.canWrite ? (
                              <div className="grid grid-cols-1 gap-1.5">
                                <select
                                  aria-label="Mover etapa"
                                  value={deal.stage}
                                  disabled={isMutating}
                                  onChange={(e) =>
                                    handleMoveStage(
                                      deal.id,
                                      e.target.value as DealStage
                                    )
                                  }
                                  className="h-8 w-full rounded-xl border border-zinc-200/80 bg-white px-2 text-[11px] text-zinc-800 disabled:opacity-50 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-200"
                                >
                                  {DEAL_STAGE_COLUMNS.map((opt) => (
                                    <option key={opt.key} value={opt.key}>
                                      Etapa: {opt.shortLabel}
                                    </option>
                                  ))}
                                </select>

                                <select
                                  aria-label="Asignar agente"
                                  value={deal.assignedTo ?? ""}
                                  disabled={isMutating}
                                  onChange={(e) =>
                                    handleAssignAgent(deal.id, e.target.value)
                                  }
                                  className="h-8 w-full rounded-xl border border-zinc-200/80 bg-white px-2 text-[11px] text-zinc-800 disabled:opacity-50 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-200"
                                >
                                  <option value="">Sin asignar (broker)</option>
                                  {data.agents.map((a) => (
                                    <option key={a.id} value={a.id}>
                                      Agente: {a.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            ) : null}

                            {/* Action Row: CHAT, Visita, Editar, Eliminar */}
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              <Link
                                href={chatHref}
                                className="inline-flex h-7 items-center gap-1 rounded-full bg-emerald-500 px-2.5 text-[10px] font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
                              >
                                <MessageSquare className="h-3 w-3" />
                                CHAT
                              </Link>

                              <Link
                                href={`/calendar?dealId=${deal.id}`}
                                className="inline-flex h-7 items-center gap-1 rounded-full border border-zinc-200/80 bg-white px-2.5 text-[10px] font-medium text-zinc-700 hover:border-emerald-500/40 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-200"
                              >
                                <Calendar className="h-3 w-3" />
                                Visita
                              </Link>

                              {data.canWrite ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(deal)}
                                    className="inline-flex h-7 items-center gap-1 rounded-full border border-zinc-200/80 bg-white px-2.5 text-[10px] font-medium text-zinc-700 hover:border-zinc-400 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-200"
                                  >
                                    <Edit3 className="h-3 w-3" />
                                    Editar
                                  </button>

                                  <button
                                    type="button"
                                    disabled={isMutating}
                                    onClick={() => {
                                      setFeedbackError(null);
                                      setConfirmDeleteDeal(deal);
                                    }}
                                    aria-label="Eliminar oportunidad"
                                    className="ml-auto inline-flex h-7 w-7 items-center justify-center rounded-full border border-red-500/20 text-red-600 transition-colors hover:bg-red-500/10 disabled:opacity-50 dark:text-red-400"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </>
                              ) : null}
                            </div>
                          </div>
                        ) : null}
                      </article>
                    );
                  })
                )}
              </div>
            </section>
          );
        })}
      </div>

      {modalOpen ? (
        <DealFormModal
          key={editingDeal?.id ?? `new-${modalDefaultStage}`}
          deal={editingDeal}
          defaultStage={modalDefaultStage}
          defaultCurrency={data.defaultCurrency}
          contacts={data.contacts}
          properties={data.properties}
          agents={data.agents}
          onClose={() => {
            setModalOpen(false);
            setEditingDeal(null);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(confirmDeleteDeal)}
        onClose={() => setConfirmDeleteDeal(null)}
        onConfirm={executeDelete}
        title="Archivar oportunidad"
        description={
          confirmDeleteDeal
            ? `¿Deseas archivar "${confirmDeleteDeal.title}" del embudo comercial? El registro quedará preservado en auditoría.`
            : ""
        }
        confirmLabel="Archivar oportunidad"
        isPending={isMutating}
        error={feedbackError}
      />
    </div>
  );
}
