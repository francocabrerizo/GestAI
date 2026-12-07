"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  CheckCircle2,
  ClipboardList,
  Loader2,
  MapPin,
  MessageCircle,
  MessageSquare,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  User,
  Wrench,
  X,
} from "lucide-react";
import type { Currency } from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { openGestAiCopilot } from "@/shared/lib/copilot-events";
import { formatDateTimeInTimezone } from "@/shared/lib/dates";
import { formatMoney } from "@/shared/lib/format";
import { normalizeSearchText } from "@/shared/lib/search";
import {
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
  createServiceReviewAction,
  createWorkOrderAction,
  updateWorkOrderStatusAction,
} from "../actions";
import {
  CHARGED_TO_LABELS,
  WORK_ORDER_CATEGORY_LABELS,
  WORK_ORDER_PRIORITY_META,
  WORK_ORDER_STATUS_META,
  type MaintenanceWorkspaceData,
  type WorkOrderCategory,
  type WorkOrderChargedTo,
  type WorkOrderPriority,
  type WorkOrderStatus,
  type WorkOrderViewItem,
} from "../domain";
import { WorkOrderDetailModal } from "./WorkOrderDetailModal";

interface MaintenanceClientViewProps {
  data: MaintenanceWorkspaceData;
  canUseAi: boolean;
  initialWorkOrderId?: string;
}

type MaintenanceTab = "active" | "resolved";
type ActiveSubFilter = "all" | "open" | "scheduled" | "in_progress";

function buildWhatsAppHref(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/[^\d]/g, "");
  if (digits.length < 7) return null;
  return `https://wa.me/${digits}`;
}

export function MaintenanceClientView({
  data,
  canUseAi,
  initialWorkOrderId,
}: MaintenanceClientViewProps) {
  const router = useRouter();
  const toast = useToast();
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const initialOrder = initialWorkOrderId
    ? data.workOrders.find((o) => o.id === initialWorkOrderId) ?? null
    : null;

  const [activeTab, setActiveTab] = useState<MaintenanceTab>(
    initialOrder?.status === "completed" ? "resolved" : "active"
  );
  const [activeSubFilter, setActiveSubFilter] =
    useState<ActiveSubFilter>("all");
  const [search, setSearch] = useState("");
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(
    initialOrder?.id ?? null
  );
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [reviewOrder, setReviewOrder] = useState<WorkOrderViewItem | null>(
    null
  );
  const [completeOrder, setCompleteOrder] = useState<WorkOrderViewItem | null>(
    null
  );
  const [actualCostInput, setActualCostInput] = useState("");
  const [reviewScore, setReviewScore] = useState(9);
  const [reviewComment, setReviewComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // Create form fields
  const [propertyId, setPropertyId] = useState("");
  const [contractId, setContractId] = useState("");
  const [reportedByContactId, setReportedByContactId] = useState("");
  const [assignedMemberId, setAssignedMemberId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<WorkOrderCategory>("plumbing");
  const [priority, setPriority] = useState<WorkOrderPriority>("medium");
  const [scheduledFor, setScheduledFor] = useState("");
  const [estimatedCost, setEstimatedCost] = useState("");
  const [currency, setCurrency] = useState<Currency>(data.defaultCurrency);
  const [chargedTo, setChargedTo] = useState<WorkOrderChargedTo>("owner");

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (
        event.key === "/" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !selectedOrderId &&
        !createModalOpen &&
        !completeOrder &&
        !reviewOrder
      ) {
        const target = event.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT" ||
            target.isContentEditable)
        ) {
          return;
        }
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [selectedOrderId, createModalOpen, completeOrder, reviewOrder]);

  const activeOrders = useMemo(
    () =>
      data.workOrders.filter(
        (o) =>
          o.status === "open" ||
          o.status === "scheduled" ||
          o.status === "in_progress"
      ),
    [data.workOrders]
  );

  const resolvedOrders = useMemo(
    () => data.workOrders.filter((o) => o.status === "completed"),
    [data.workOrders]
  );

  const filteredOrders = useMemo(() => {
    const q = normalizeSearchText(search);
    const pool = activeTab === "active" ? activeOrders : resolvedOrders;

    return pool.filter((order) => {
      if (
        activeTab === "active" &&
        activeSubFilter !== "all" &&
        order.status !== activeSubFilter
      ) {
        return false;
      }
      if (q) {
        const hay = normalizeSearchText(
          [
            order.title,
            order.description,
            order.propertyTitle,
            order.propertyAddress,
            order.propertyNeighborhood,
            order.assignedMemberName,
            order.reportedByName,
            WORK_ORDER_CATEGORY_LABELS[order.category],
          ]
            .filter(Boolean)
            .join(" ")
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeOrders, resolvedOrders, activeTab, activeSubFilter, search]);

  const selectedOrder = useMemo(
    () =>
      selectedOrderId
        ? data.workOrders.find((o) => o.id === selectedOrderId) ?? null
        : null,
    [data.workOrders, selectedOrderId]
  );

  const hasActiveFilters =
    search.trim().length > 0 ||
    (activeTab === "active" && activeSubFilter !== "all");

  function clearFilters() {
    setSearch("");
    setActiveSubFilter("all");
  }

  function handleCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isPending) return;
    setError(null);
    startTransition(async () => {
      const res = await createWorkOrderAction({
        propertyId,
        contractId: contractId || undefined,
        reportedByContactId: reportedByContactId || undefined,
        assignedMemberId: assignedMemberId || undefined,
        title,
        description,
        category,
        priority,
        scheduledFor: scheduledFor || undefined,
        estimatedCost: estimatedCost || undefined,
        currency,
        chargedTo,
      });

      if (!res.ok) {
        setError(res.error ?? "No se pudo crear la orden.");
        return;
      }

      toast.success("Solicitud creada", title);
      setTitle("");
      setDescription("");
      setEstimatedCost("");
      setCreateModalOpen(false);
      setActiveTab("active");
      router.refresh();
    });
  }

  function handleQuickStatus(workOrderId: string, status: WorkOrderStatus) {
    if (isPending) return;
    setError(null);
    startTransition(async () => {
      const res = await updateWorkOrderStatusAction({ workOrderId, status });
      if (!res.ok) {
        setError(res.error ?? "No se pudo actualizar la orden.");
        return;
      }
      toast.success("Estado actualizado", WORK_ORDER_STATUS_META[status].label);
      if (status === "canceled") {
        setSelectedOrderId(null);
      }
      router.refresh();
    });
  }

  function handleSaveAssignmentAndBudget(payload: {
    workOrderId: string;
    status: WorkOrderStatus;
    assignedMemberId?: string;
    estimatedCost?: string;
    chargedTo: WorkOrderChargedTo;
  }) {
    if (isPending) return;
    setError(null);
    startTransition(async () => {
      const res = await updateWorkOrderStatusAction(payload);
      if (!res.ok) {
        setError(res.error ?? "No se pudieron guardar los cambios.");
        return;
      }
      toast.success("Orden actualizada", "Técnico y presupuesto guardados.");
      router.refresh();
    });
  }

  function handleCompleteSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isPending || !completeOrder) return;
    setError(null);

    startTransition(async () => {
      const res = await updateWorkOrderStatusAction({
        workOrderId: completeOrder.id,
        status: "completed",
        actualCost: actualCostInput || undefined,
      });
      if (!res.ok) {
        setError(res.error ?? "No se pudo completar la orden.");
        return;
      }
      toast.success(
        "Solicitud resuelta",
        actualCostInput
          ? "Costo real registrado en Facturación."
          : "Orden marcada como resuelta."
      );
      setCompleteOrder(null);
      setSelectedOrderId(null);
      setActualCostInput("");
      setActiveTab("resolved");
      router.refresh();
    });
  }

  function handleReviewSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isPending || !reviewOrder || !reviewOrder.assignedMemberId) return;
    setError(null);

    startTransition(async () => {
      const res = await createServiceReviewAction({
        workOrderId: reviewOrder.id,
        memberId: reviewOrder.assignedMemberId!,
        contactId: reviewOrder.reportedByContactId ?? undefined,
        score: reviewScore,
        comment: reviewComment,
        sourceChannel: "manual",
      });
      if (!res.ok) {
        setError(res.error ?? "No se pudo registrar la calificación.");
        return;
      }
      toast.success(
        "Encuesta registrada",
        `Calificación ${reviewScore}/10 aplicada al perfil del técnico.`
      );
      setReviewOrder(null);
      setReviewComment("");
      setReviewScore(9);
      router.refresh();
    });
  }

  return (
    <div className="space-y-5 pb-24 lg:pb-6">
      <PageHeader
        kicker="Operación y seguimiento técnico"
        title="Mantenimiento"
        subtitle="Solicitudes de inquilinos, coordinación con técnicos, control de caja y devolución de encuestas en un flujo claro."
        actions={
          <>
            {canUseAi ? (
              <Button
                variant="ai"
                onClick={() =>
                  openGestAiCopilot(
                    "Resume las solicitudes de mantenimiento activas, técnicos disponibles y gastos pendientes de liquidar."
                  )
                }
              >
                <Sparkles className="h-3.5 w-3.5" />
                Gestionar mantenimiento con Gest AI
              </Button>
            ) : null}

            {data.canWrite ? (
              <Button
                variant="primary"
                onClick={() => {
                  setError(null);
                  setCreateModalOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Nueva solicitud
              </Button>
            ) : null}
          </>
        }
      />

      {/* Conmutador de 2 bloques claros + Buscador por dirección */}
      <SurfaceCard padding="sm" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Bloques de mantenimiento"
            className="grid w-full grid-cols-2 gap-1 rounded-2xl bg-[var(--bg-inset)] p-1 ring-1 ring-inset ring-[var(--border-subtle)] sm:w-auto sm:min-w-[380px]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "active"}
              onClick={() => setActiveTab("active")}
              className={cn(
                "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-all duration-150",
                activeTab === "active"
                  ? "bg-emerald-600 text-white shadow-[var(--accent-glow)] dark:bg-emerald-400 dark:text-[#090A0A]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              <span>Solicitudes ingresadas</span>
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums",
                  activeTab === "active"
                    ? "bg-white/20 text-white dark:bg-black/15 dark:text-[#090A0A]"
                    : "bg-[var(--bg-surface)] text-[var(--text-muted)]"
                )}
              >
                {activeOrders.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "resolved"}
              onClick={() => setActiveTab("resolved")}
              className={cn(
                "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-all duration-150",
                activeTab === "resolved"
                  ? "bg-emerald-600 text-white shadow-[var(--accent-glow)] dark:bg-emerald-400 dark:text-[#090A0A]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Solicitudes resueltas</span>
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums",
                  activeTab === "resolved"
                    ? "bg-white/20 text-white dark:bg-black/15 dark:text-[#090A0A]"
                    : "bg-[var(--bg-surface)] text-[var(--text-muted)]"
                )}
              >
                {resolvedOrders.length}
              </span>
            </button>
          </div>

          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              ref={searchInputRef}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por dirección, propiedad, técnico o tema..."
              className="h-9 w-full rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] pl-9 pr-9 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500/60 focus:outline-none"
            />
            {search ? (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Limpiar búsqueda"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3 w-3" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Sub-filtros de estado solo en pestaña Activas */}
        {activeTab === "active" ? (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-2.5">
            {(
              [
                { id: "all", label: `Todas activas (${activeOrders.length})` },
                {
                  id: "open",
                  label: `Ingresadas (${activeOrders.filter((o) => o.status === "open").length})`,
                },
                {
                  id: "scheduled",
                  label: `Programadas (${activeOrders.filter((o) => o.status === "scheduled").length})`,
                },
                {
                  id: "in_progress",
                  label: `En curso (${activeOrders.filter((o) => o.status === "in_progress").length})`,
                },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setActiveSubFilter(chip.id)}
                className={cn(
                  "rounded-full px-3 py-1 text-[11px] font-semibold transition-colors",
                  activeSubFilter === chip.id
                    ? "border border-emerald-500/40 bg-emerald-500/14 text-emerald-700 dark:border-emerald-400/35 dark:bg-emerald-400/14 dark:text-emerald-300"
                    : "border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                )}
              >
                {chip.label}
              </button>
            ))}

            {hasActiveFilters ? (
              <button
                type="button"
                onClick={clearFilters}
                className="ml-auto inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
              >
                <RotateCcw className="h-3 w-3" />
                Limpiar filtros
              </button>
            ) : null}
          </div>
        ) : hasActiveFilters ? (
          <div className="flex justify-end border-t border-[var(--border-subtle)] pt-2">
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
            >
              <RotateCcw className="h-3 w-3" />
              Limpiar búsqueda
            </button>
          </div>
        ) : null}
      </SurfaceCard>

      {error && !createModalOpen && !completeOrder && !reviewOrder && !selectedOrder ? (
        <InlineAlert
          variant="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      ) : null}

      {/* Grilla de tarjetas según pestaña activa */}
      {filteredOrders.length === 0 ? (
        <EmptyState
          icon={<Wrench className="h-5 w-5" />}
          title={
            hasActiveFilters
              ? "No encontramos solicitudes con esa búsqueda"
              : activeTab === "active"
                ? "No hay solicitudes pendientes"
                : "Todavía no hay solicitudes resueltas"
          }
          description={
            hasActiveFilters
              ? "Prueba buscando otra dirección, barrio, técnico o limpia los filtros."
              : activeTab === "active"
                ? "Cuando ingrese un reclamo de mantenimiento aparecerá aquí para asignar técnico y seguir su avance."
                : "Cuando cierres una orden con su costo real aparecerá aquí junto a su estado de caja y la encuesta del inquilino."
          }
          action={
            hasActiveFilters ? (
              <Button variant="secondary" size="sm" onClick={clearFilters}>
                <RotateCcw className="h-3.5 w-3.5" />
                Limpiar filtros
              </Button>
            ) : data.canWrite && activeTab === "active" ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setCreateModalOpen(true)}
              >
                <Plus className="h-3.5 w-3.5" />
                Nueva solicitud
              </Button>
            ) : undefined
          }
        />
      ) : activeTab === "active" ? (
        /* BLOQUE 1: SOLICITUDES INGRESADAS (ACTIVAS) */
        <div className="grid gap-4 md:grid-cols-2">
          {filteredOrders.map((order) => {
            const st = WORK_ORDER_STATUS_META[order.status];
            const prio = WORK_ORDER_PRIORITY_META[order.priority];
            const techWaHref = buildWhatsAppHref(order.assignedMemberPhone);

            return (
              <SurfaceCard
                key={order.id}
                padding="md"
                className="flex flex-col justify-between gap-3.5 transition-all duration-150 hover:border-[var(--border-strong)]"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 text-[10px] font-semibold",
                          st.badgeClass
                        )}
                      >
                        {st.label}
                      </span>
                      <span
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                          prio.badgeClass
                        )}
                      >
                        {prio.label}
                      </span>
                      <span className="rounded-full bg-[var(--bg-inset)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                        {WORK_ORDER_CATEGORY_LABELS[order.category]}
                      </span>
                    </div>

                    <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      {order.estimatedCost !== null
                        ? `Est. ${formatMoney(order.estimatedCost, order.currency)}`
                        : "Sin presupuesto"}
                    </span>
                  </div>

                  <div>
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setSelectedOrderId(order.id);
                      }}
                      className="text-left text-sm font-semibold text-[var(--text-primary)] transition-colors hover:text-emerald-600 dark:hover:text-emerald-400"
                    >
                      {order.title}
                    </button>

                    <div className="mt-1 space-y-0.5 text-xs text-[var(--text-secondary)]">
                      {order.propertyAddress ? (
                        <p className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                          <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                          <span className="truncate">
                            {order.propertyAddress}
                            {order.propertyNeighborhood
                              ? ` · ${order.propertyNeighborhood}`
                              : ""}
                          </span>
                        </p>
                      ) : null}
                      <p className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                        <Building2 className="h-3 w-3 shrink-0" />
                        <span className="truncate">{order.propertyTitle}</span>
                      </p>
                    </div>
                  </div>

                  {order.description ? (
                    <p className="line-clamp-2 text-xs text-[var(--text-secondary)]">
                      {order.description}
                    </p>
                  ) : null}

                  <InsetTile
                    padding="sm"
                    className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                      <Wrench className="h-3 w-3 text-emerald-500" />
                      Técnico:{" "}
                      <strong className="text-[var(--text-primary)]">
                        {order.assignedMemberName ?? "Sin asignar"}
                      </strong>
                    </span>
                    <span className="text-[var(--text-muted)]">
                      Cargo: {CHARGED_TO_LABELS[order.chargedTo]}
                    </span>
                  </InsetTile>
                </div>

                {/* Acciones limpias: Inspeccionar + Chat con técnico (interno / WhatsApp) */}
                <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setError(null);
                      setSelectedOrderId(order.id);
                    }}
                  >
                    Inspeccionar caso
                  </Button>

                  {order.assignedMemberUserId ? (
                    <Link
                      href={`/team?dm=${order.assignedMemberUserId}`}
                      prefetch
                      className="inline-flex h-8 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/18 dark:border-emerald-400/25 dark:text-emerald-300"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      Chat técnico
                    </Link>
                  ) : null}

                  {techWaHref ? (
                    <a
                      href={techWaHref}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
                    >
                      <MessageCircle className="h-3.5 w-3.5 text-emerald-500" />
                      WhatsApp
                    </a>
                  ) : null}

                  {data.canWrite ? (
                    <Button
                      variant="primary"
                      size="sm"
                      className="ml-auto"
                      disabled={isPending}
                      onClick={() => {
                        setError(null);
                        setCompleteOrder(order);
                        setActualCostInput(
                          order.estimatedCost !== null
                            ? String(order.estimatedCost)
                            : ""
                        );
                      }}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Resolver
                    </Button>
                  ) : null}
                </div>
              </SurfaceCard>
            );
          })}
        </div>
      ) : (
        /* BLOQUE 2: SOLICITUDES RESUELTAS (con costo real, dirección, caja y devolución completa del inquilino) */
        <div className="grid gap-4 md:grid-cols-2">
          {filteredOrders.map((order) => {
            const accountingBadge = order.settledInEntryId
              ? {
                  label: "Liquidado al propietario",
                  className:
                    "border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
                }
              : order.financialEntryStatus === "paid"
                ? {
                    label: "Pagado en caja",
                    className:
                      "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
                  }
                : order.chargedTo === "owner" && (order.actualCost ?? 0) > 0
                  ? {
                      label: "Pendiente de liquidar",
                      className:
                        "border-amber-500/30 bg-amber-500/12 text-amber-800 dark:text-amber-300",
                    }
                  : {
                      label: "Registrado en caja",
                      className:
                        "border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)]",
                    };

            return (
              <SurfaceCard
                key={order.id}
                padding="md"
                className="flex flex-col justify-between gap-3.5 transition-all duration-150 hover:border-[var(--border-strong)]"
              >
                <div className="space-y-3">
                  {/* Encabezado: rubro + estado contable + costo real */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full border border-emerald-500/25 bg-emerald-500/12 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                        Resuelta
                      </span>
                      <span className="rounded-full bg-[var(--bg-inset)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                        {WORK_ORDER_CATEGORY_LABELS[order.category]}
                      </span>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                          accountingBadge.className
                        )}
                      >
                        <Receipt className="h-2.5 w-2.5" />
                        {accountingBadge.label}
                      </span>
                    </div>

                    <div className="text-right">
                      <p className="font-mono text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {order.actualCost !== null
                          ? formatMoney(order.actualCost, order.currency)
                          : "Sin costo"}
                      </p>
                      <p className="text-[10px] text-[var(--text-muted)]">
                        Cargo: {CHARGED_TO_LABELS[order.chargedTo]}
                      </p>
                    </div>
                  </div>

                  {/* Título + qué se reparó + dirección exacta */}
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setSelectedOrderId(order.id);
                      }}
                      className="text-left text-sm font-semibold text-[var(--text-primary)] transition-colors hover:text-emerald-600 dark:hover:text-emerald-400"
                    >
                      {order.title}
                    </button>

                    {order.description ? (
                      <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                        {order.description}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs">
                      <span className="flex items-center gap-1 font-medium text-[var(--text-primary)]">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                        {order.propertyAddress ?? order.propertyTitle}
                      </span>
                      {order.assignedMemberName ? (
                        <span className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                          <User className="h-3 w-3 text-[var(--text-muted)]" />
                          Técnico: {order.assignedMemberName}
                        </span>
                      ) : null}
                      {order.completedAt ? (
                        <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                          {formatDateTimeInTimezone(
                            order.completedAt,
                            data.organizationTimezone
                          )}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {/* Devolución completa de la encuesta del inquilino */}
                  {order.reviewScore !== null ? (
                    <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.08] p-3.5 dark:border-amber-400/20">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                          Encuesta del inquilino:{" "}
                          <span className="font-mono tabular-nums">
                            {order.reviewScore}/10
                          </span>
                        </span>
                        {order.reportedByName ? (
                          <span className="text-[11px] text-[var(--text-muted)]">
                            {order.reportedByName}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-primary)]">
                        {order.reviewComment ||
                          "Sin comentario adicional del inquilino."}
                      </p>
                    </div>
                  ) : (
                    <InsetTile
                      padding="sm"
                      className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]"
                    >
                      <span>Aún sin devolución de encuesta del inquilino.</span>
                      {data.canWrite && order.assignedMemberId ? (
                        <button
                          type="button"
                          onClick={() => {
                            setError(null);
                            setReviewOrder(order);
                            setReviewScore(9);
                            setReviewComment("");
                          }}
                          className="inline-flex items-center gap-1 font-semibold text-amber-700 hover:underline dark:text-amber-300"
                        >
                          <Star className="h-3 w-3" />
                          Cargar encuesta
                        </button>
                      ) : null}
                    </InsetTile>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setError(null);
                      setSelectedOrderId(order.id);
                    }}
                  >
                    Ver detalle completo
                  </Button>
                  <Link
                    href="/billing"
                    prefetch
                    className="text-[11px] font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                  >
                    Ver en Facturación
                  </Link>
                </div>
              </SurfaceCard>
            );
          })}
        </div>
      )}

      {/* Modal de inspección completa de la solicitud */}
      <WorkOrderDetailModal
        key={selectedOrder?.id ?? "closed"}
        order={selectedOrder}
        open={Boolean(selectedOrder)}
        onClose={() => {
          setError(null);
          setSelectedOrderId(null);
        }}
        members={data.members}
        canWrite={data.canWrite}
        organizationTimezone={data.organizationTimezone}
        isPending={isPending}
        error={error}
        onClearError={() => setError(null)}
        onSaveAssignmentAndBudget={handleSaveAssignmentAndBudget}
        onQuickStatus={handleQuickStatus}
        onRequestComplete={(ord) => {
          setError(null);
          setCompleteOrder(ord);
          setActualCostInput(
            ord.estimatedCost !== null ? String(ord.estimatedCost) : ""
          );
        }}
        onRequestReview={(ord) => {
          setError(null);
          setReviewOrder(ord);
          setReviewScore(9);
          setReviewComment("");
        }}
      />

      {/* Modal: Nueva orden de trabajo */}
      <Modal
        open={createModalOpen}
        onClose={() => {
          setError(null);
          setCreateModalOpen(false);
        }}
        title="Nueva solicitud de mantenimiento"
        subtitle="Vincula propiedad, inquilino, técnico y presupuesto estimado."
        maxWidth="lg"
        preventClose={isPending}
      >
        <form onSubmit={handleCreate} className="space-y-3.5">
          {error ? (
            <InlineAlert
              variant="error"
              message={error}
              onDismiss={() => setError(null)}
            />
          ) : null}

          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Título del reclamo *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej. Pérdida de agua bajo mesada cocina"
              className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3.5 text-sm text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Propiedad *
              </label>
              <select
                required
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 text-xs text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
              >
                <option value="">Seleccionar propiedad...</option>
                {data.properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.secondary ? `${p.secondary} — ${p.label}` : p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Contrato vinculado
              </label>
              <select
                value={contractId}
                onChange={(e) => setContractId(e.target.value)}
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 text-xs text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
              >
                <option value="">Opcional</option>
                {data.contracts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Reportado por (inquilino/contacto)
              </label>
              <select
                value={reportedByContactId}
                onChange={(e) => setReportedByContactId(e.target.value)}
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 text-xs text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
              >
                <option value="">Opcional</option>
                {data.contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Técnico / Profesional asignado
              </label>
              <select
                value={assignedMemberId}
                onChange={(e) => setAssignedMemberId(e.target.value)}
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 text-xs text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
              >
                <option value="">Sin asignar aún</option>
                {data.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} {m.secondary ? `(${m.secondary})` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Rubro
              </label>
              <select
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as WorkOrderCategory)
                }
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 text-xs text-[var(--text-primary)]"
              >
                {Object.entries(WORK_ORDER_CATEGORY_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Prioridad
              </label>
              <select
                value={priority}
                onChange={(e) =>
                  setPriority(e.target.value as WorkOrderPriority)
                }
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 text-xs text-[var(--text-primary)]"
              >
                <option value="urgent">Urgente</option>
                <option value="high">Alta</option>
                <option value="medium">Media</option>
                <option value="low">Baja</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Cargo contable
              </label>
              <select
                value={chargedTo}
                onChange={(e) =>
                  setChargedTo(e.target.value as WorkOrderChargedTo)
                }
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 text-xs text-[var(--text-primary)]"
              >
                <option value="owner">Propietario</option>
                <option value="tenant">Inquilino</option>
                <option value="agency">Inmobiliaria</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Costo estimado
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={estimatedCost}
                onChange={(e) => setEstimatedCost(e.target.value)}
                placeholder="0"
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
                Visita programada
              </label>
              <input
                type="datetime-local"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 font-mono text-xs text-[var(--text-primary)]"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Detalle del problema / trabajo requerido
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Descripción útil para el técnico y registro de la reparación..."
              className="w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] p-3 text-xs text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              disabled={isPending}
              onClick={() => {
                setError(null);
                setCreateModalOpen(false);
              }}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              isPending={isPending}
              pendingLabel="Guardando..."
            >
              Crear solicitud
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Resolver orden + registrar costo real en caja */}
      <Modal
        open={Boolean(completeOrder)}
        onClose={() => {
          setError(null);
          setCompleteOrder(null);
        }}
        title="Marcar solicitud como resuelta"
        subtitle={
          completeOrder
            ? `${completeOrder.title} · ${completeOrder.propertyAddress ?? completeOrder.propertyTitle}`
            : undefined
        }
        maxWidth="md"
        preventClose={isPending}
      >
        {completeOrder ? (
          <form onSubmit={handleCompleteSubmit} className="space-y-4">
            {error ? (
              <InlineAlert
                variant="error"
                message={error}
                onDismiss={() => setError(null)}
              />
            ) : null}

            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Costo final real ({completeOrder.currency})
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={actualCostInput}
                onChange={(e) => setActualCostInput(e.target.value)}
                placeholder="Ej. 45000"
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3.5 font-mono text-sm tabular-nums text-[var(--text-primary)]"
              />
              <p className="text-[11px] text-[var(--text-muted)]">
                Si ingresas un monto mayor a 0, se creará automáticamente el
                gasto en Facturación (cargo a{" "}
                <strong>{CHARGED_TO_LABELS[completeOrder.chargedTo]}</strong>).
              </p>
            </div>

            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                disabled={isPending}
                onClick={() => {
                  setError(null);
                  setCompleteOrder(null);
                }}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                variant="primary"
                isPending={isPending}
                pendingLabel="Guardando..."
              >
                {isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                Confirmar resolución
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Modal: Registrar encuesta del inquilino (1 al 10) */}
      <Modal
        open={Boolean(reviewOrder)}
        onClose={() => {
          setError(null);
          setReviewOrder(null);
        }}
        title="Encuesta del inquilino (1 al 10)"
        subtitle={
          reviewOrder
            ? `Profesional: ${reviewOrder.assignedMemberName ?? "Técnico"} · ${reviewOrder.title}`
            : undefined
        }
        maxWidth="md"
        preventClose={isPending}
      >
        {reviewOrder ? (
          <form onSubmit={handleReviewSubmit} className="space-y-4">
            {error ? (
              <InlineAlert
                variant="error"
                message={error}
                onDismiss={() => setError(null)}
              />
            ) : null}

            <div className="space-y-2">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Puntaje (1 = malo · 10 = excelente)
              </label>
              <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-10">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => setReviewScore(num)}
                    className={cn(
                      "h-9 rounded-xl font-mono text-xs font-semibold tabular-nums transition-colors",
                      reviewScore === num
                        ? "bg-emerald-600 text-white dark:bg-emerald-400 dark:text-[#090A0A]"
                        : "border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    {num}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Devolución del inquilino sobre el profesional
              </label>
              <textarea
                rows={3}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="Ej. Llegó puntual, resolvió el problema y dejó todo limpio."
                className="w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] p-3 text-xs text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                disabled={isPending}
                onClick={() => {
                  setError(null);
                  setReviewOrder(null);
                }}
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
