"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  CheckCircle2,
  Loader2,
  Plus,
  Search,
  Star,
  User,
  Wrench,
} from "lucide-react";
import type { Currency } from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { formatDateTimeInTimezone } from "@/shared/lib/dates";
import { formatMoney } from "@/shared/lib/format";
import { EmptyState, InlineAlert, Modal } from "@/shared/ui";
import {
  createServiceReviewAction,
  createWorkOrderAction,
  updateWorkOrderStatusAction,
} from "../actions";
import {
  CHARGED_TO_LABELS,
  WORK_ORDER_CATEGORY_LABELS,
  WORK_ORDER_STATUS_META,
  type MaintenanceWorkspaceData,
  type WorkOrderCategory,
  type WorkOrderChargedTo,
  type WorkOrderPriority,
  type WorkOrderStatus,
  type WorkOrderViewItem,
} from "../domain";

interface MaintenanceClientViewProps {
  data: MaintenanceWorkspaceData;
}

export function MaintenanceClientView({ data }: MaintenanceClientViewProps) {
  const router = useRouter();
  const [statusFilter, setStatusFilter] = useState<
    WorkOrderStatus | "all" | "active"
  >("all");
  const [search, setSearch] = useState("");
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

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.workOrders.filter((order) => {
      if (statusFilter === "active") {
        if (
          order.status !== "open" &&
          order.status !== "scheduled" &&
          order.status !== "in_progress"
        ) {
          return false;
        }
      } else if (statusFilter !== "all" && order.status !== statusFilter) {
        return false;
      }
      if (q) {
        const hay = [
          order.title,
          order.propertyTitle,
          order.assignedMemberName,
          order.reportedByName,
          WORK_ORDER_CATEGORY_LABELS[order.category],
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.workOrders, statusFilter, search]);

  const openCount = data.workOrders.filter(
    (o) =>
      o.status === "open" ||
      o.status === "scheduled" ||
      o.status === "in_progress"
  ).length;
  const completedCount = data.workOrders.filter(
    (o) => o.status === "completed"
  ).length;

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

      setTitle("");
      setDescription("");
      setEstimatedCost("");
      setCreateModalOpen(false);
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
      setCompleteOrder(null);
      setActualCostInput("");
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
      setReviewOrder(null);
      setReviewComment("");
      setReviewScore(9);
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            Mantenimiento
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Órdenes de trabajo vinculadas a propiedades, contratos, técnicos y
            calificación post-visita 1 al 10 conectada con Mi equipo y
            Facturación.
          </p>
        </div>

        {data.canWrite ? (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setCreateModalOpen(true);
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
          >
            <Plus className="h-4 w-4" />
            Nueva orden de trabajo
          </button>
        ) : null}
      </header>

      {/* Filters & quick counters */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-zinc-200/70 bg-white p-4 dark:border-white/[0.06] dark:bg-[#111313]">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "all", label: `Todas (${data.workOrders.length})` },
            { id: "active", label: `Activas (${openCount})` },
            { id: "scheduled", label: "Programadas" },
            { id: "in_progress", label: "En curso" },
            { id: "completed", label: `Completadas (${completedCount})` },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                setStatusFilter(
                  item.id as WorkOrderStatus | "all" | "active"
                )
              }
              className={cn(
                "rounded-full px-3 py-1 text-xs font-medium transition-colors",
                statusFilter === item.id
                  ? "bg-emerald-500 text-zinc-950"
                  : "border border-zinc-200/80 text-zinc-600 hover:text-zinc-950 dark:border-white/[0.08] dark:text-zinc-400 dark:hover:text-zinc-100"
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-56">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar incidencia o técnico..."
            className="h-9 w-full rounded-full border border-zinc-200/80 bg-[#F7F9F8] pl-8 pr-3 text-xs text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
          />
        </div>
      </section>

      {error && !createModalOpen && !completeOrder && !reviewOrder ? (
        <InlineAlert
          variant="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      ) : null}

      {/* Work Orders Grid */}
      {filteredOrders.length === 0 ? (
        <EmptyState
          icon={<Wrench className="h-5 w-5" />}
          title="No hay órdenes de trabajo con este filtro"
          description="Registra una nueva incidencia para asignarla a un técnico y controlar su costo."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filteredOrders.map((order) => {
            const stMeta = WORK_ORDER_STATUS_META[order.status];
            const displayCost = order.actualCost ?? order.estimatedCost;

            return (
              <article
                key={order.id}
                className="flex flex-col justify-between rounded-3xl border border-zinc-200/70 bg-white p-5 dark:border-white/[0.06] dark:bg-[#111313]"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 text-[10px] font-semibold",
                          stMeta.badgeClass
                        )}
                      >
                        {stMeta.label}
                      </span>
                      <span className="rounded-full border border-zinc-200/80 bg-[#F7F9F8] px-2.5 py-0.5 text-[10px] font-medium text-zinc-600 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-300">
                        {WORK_ORDER_CATEGORY_LABELS[order.category]}
                      </span>
                      <span className="rounded-full border border-zinc-200/80 px-2 py-0.5 text-[10px] text-zinc-500 dark:border-white/[0.08]">
                        Cargo: {CHARGED_TO_LABELS[order.chargedTo]}
                      </span>
                    </div>

                    {displayCost !== null ? (
                      <span className="font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {formatMoney(displayCost, order.currency)}
                      </span>
                    ) : null}
                  </div>

                  <h3 className="mt-3 break-words text-base font-semibold text-zinc-950 dark:text-zinc-100">
                    {order.title}
                  </h3>

                  {order.description ? (
                    <p className="mt-1 break-words text-xs text-zinc-600 dark:text-zinc-400">
                      {order.description}
                    </p>
                  ) : null}

                  <div className="mt-3 space-y-1 text-xs text-zinc-600 dark:text-zinc-400">
                    <div className="flex items-center gap-1.5">
                      <Building2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      <span className="break-words">{order.propertyTitle}</span>
                    </div>
                    {order.assignedMemberName ? (
                      <div className="flex items-center gap-1.5">
                        <Wrench className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                        <span>Técnico: {order.assignedMemberName}</span>
                      </div>
                    ) : null}
                    {order.reportedByName ? (
                      <div className="flex items-center gap-1.5">
                        <User className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                        <span>Reportó: {order.reportedByName}</span>
                      </div>
                    ) : null}
                    <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      Creada:{" "}
                      {formatDateTimeInTimezone(
                        order.createdAt,
                        data.organizationTimezone
                      )}
                    </p>
                  </div>

                  {order.reviewScore !== null ? (
                    <div className="mt-3 inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      <Star className="h-3.5 w-3.5 shrink-0 fill-current" />
                      <span className="break-words">
                        Calificación post-visita: {order.reviewScore}/10
                        {order.reviewComment ? ` — "${order.reviewComment}"` : ""}
                      </span>
                    </div>
                  ) : null}
                </div>

                {/* Action row */}
                {data.canWrite ? (
                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-zinc-200/70 pt-3 dark:border-white/[0.06]">
                    {order.status === "open" || order.status === "scheduled" ? (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() =>
                          handleQuickStatus(order.id, "in_progress")
                        }
                        className="h-8 rounded-full border border-zinc-200/80 px-3 text-[11px] font-medium text-zinc-700 hover:border-emerald-500/40 dark:border-white/[0.08] dark:text-zinc-200"
                      >
                        Iniciar trabajo
                      </button>
                    ) : null}

                    {order.status !== "completed" &&
                    order.status !== "canceled" ? (
                      <button
                        type="button"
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
                        className="inline-flex h-8 items-center gap-1 rounded-full bg-emerald-500 px-3 text-[11px] font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Completar y pasar a caja
                      </button>
                    ) : null}

                    {order.status === "completed" &&
                    order.assignedMemberId &&
                    order.reviewScore === null ? (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => {
                          setError(null);
                          setReviewOrder(order);
                          setReviewScore(9);
                          setReviewComment("");
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-3 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20 disabled:opacity-50 dark:text-emerald-300"
                      >
                        <Star className="h-3.5 w-3.5" />
                        Calificar técnico (1–10)
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}

      {/* Modal: Nueva orden */}
      <Modal
        open={createModalOpen}
        onClose={() => {
          setError(null);
          setCreateModalOpen(false);
        }}
        title="Nueva orden de trabajo"
        maxWidth="xl"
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

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Propiedad *
            </label>
            <select
              required
              value={propertyId}
              onChange={(e) => setPropertyId(e.target.value)}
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
              Título de la incidencia *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej. Pérdida en cañería de cocina"
              className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Rubro
              </label>
              <select
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as WorkOrderCategory)
                }
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                {(
                  Object.keys(
                    WORK_ORDER_CATEGORY_LABELS
                  ) as WorkOrderCategory[]
                ).map((k) => (
                  <option key={k} value={k}>
                    {WORK_ORDER_CATEGORY_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Prioridad
              </label>
              <select
                value={priority}
                onChange={(e) =>
                  setPriority(e.target.value as WorkOrderPriority)
                }
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="urgent">Urgente</option>
                <option value="high">Alta</option>
                <option value="medium">Media</option>
                <option value="low">Baja</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                A cargo de
              </label>
              <select
                value={chargedTo}
                onChange={(e) =>
                  setChargedTo(e.target.value as WorkOrderChargedTo)
                }
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="owner">
                  Propietario (se descuenta en liquidación)
                </option>
                <option value="tenant">Inquilino</option>
                <option value="agency">Inmobiliaria</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Técnico / Miembro asignado
              </label>
              <select
                value={assignedMemberId}
                onChange={(e) => setAssignedMemberId(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="">Sin asignar</option>
                {data.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} ({m.secondary})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Contrato activo (opcional)
              </label>
              <select
                value={contractId}
                onChange={(e) => setContractId(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="">Ninguno</option>
                {data.contracts.map((c) => (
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
                Costo estimado
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={estimatedCost}
                onChange={(e) => setEstimatedCost(e.target.value)}
                placeholder="Ej. 45000"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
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
                Reportó (contacto)
              </label>
              <select
                value={reportedByContactId}
                onChange={(e) => setReportedByContactId(e.target.value)}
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
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Fecha/hora visita (opcional)
            </label>
            <input
              type="datetime-local"
              value={scheduledFor}
              onChange={(e) => setScheduledFor(e.target.value)}
              className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-xs text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Detalle
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 py-2 text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={isPending}
              onClick={() => {
                setError(null);
                setCreateModalOpen(false);
              }}
              className="h-10 rounded-full border border-zinc-200/80 px-4 text-xs font-medium text-zinc-700 disabled:opacity-50 dark:border-white/[0.08] dark:text-zinc-300"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isPending || !propertyId || title.trim().length < 2}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-emerald-500 px-5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
            >
              {isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : null}
              {isPending ? "Creando..." : "Crear orden"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Completar orden con costo final */}
      <Modal
        open={Boolean(completeOrder)}
        onClose={() => {
          setError(null);
          setCompleteOrder(null);
        }}
        title="Completar orden de trabajo"
        subtitle={
          completeOrder
            ? `Si ingresas un costo final mayor a 0, se creará automáticamente el gasto en Facturación (${completeOrder.currency}).`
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

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Costo real ({completeOrder.currency})
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={actualCostInput}
                onChange={(e) => setActualCostInput(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 font-mono text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isPending}
                onClick={() => {
                  setError(null);
                  setCompleteOrder(null);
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
                {isPending ? "Cerrando..." : "Confirmar cierre"}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Modal: Calificación post-visita 1 al 10 */}
      <Modal
        open={Boolean(reviewOrder)}
        onClose={() => {
          setError(null);
          setReviewOrder(null);
        }}
        title="Calificación post-visita (1 al 10)"
        subtitle={
          reviewOrder
            ? `Técnico evaluado: ${reviewOrder.assignedMemberName}. El promedio se actualizará automáticamente en Mi equipo.`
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

            <div>
              <label className="mb-2 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Puntaje:{" "}
                <strong className="font-mono text-emerald-600 dark:text-emerald-400">
                  {reviewScore}/10
                </strong>
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => setReviewScore(num)}
                    className={cn(
                      "h-9 rounded-xl font-mono text-xs font-semibold transition-colors",
                      reviewScore === num
                        ? "bg-emerald-500 text-zinc-950"
                        : "border border-zinc-200/80 bg-[#F7F9F8] text-zinc-700 hover:border-emerald-500/40 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-300"
                    )}
                  >
                    {num}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Comentario del cliente / inquilino
              </label>
              <textarea
                rows={2}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="Ej. Llegó puntual y resolvió el problema prolijo."
                className="w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 py-2 text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isPending}
                onClick={() => {
                  setError(null);
                  setReviewOrder(null);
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
                {isPending ? "Guardando..." : "Guardar calificación"}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
