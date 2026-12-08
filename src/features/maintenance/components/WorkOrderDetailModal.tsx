"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  MapPin,
  MessageCircle,
  MessageSquare,
  Phone,
  Receipt,
  Save,
  Star,
  User,
  Wrench,
  XCircle,
} from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { formatDateTimeInTimezone } from "@/shared/lib/dates";
import { formatMoney } from "@/shared/lib/format";
import { sanitizeTelHref } from "@/shared/lib/safe-links";
import { Badge, Button, InlineAlert, InsetTile, Modal } from "@/shared/ui";
import {
  CHARGED_TO_LABELS,
  WORK_ORDER_CATEGORY_LABELS,
  WORK_ORDER_PRIORITY_META,
  WORK_ORDER_STATUS_META,
  type MaintenanceOption,
  type WorkOrderChargedTo,
  type WorkOrderStatus,
  type WorkOrderViewItem,
} from "../domain";

interface WorkOrderDetailModalProps {
  order: WorkOrderViewItem | null;
  open: boolean;
  onClose: () => void;
  members: MaintenanceOption[];
  canWrite: boolean;
  organizationTimezone: string;
  isPending: boolean;
  error: string | null;
  onClearError: () => void;
  onSaveAssignmentAndBudget: (payload: {
    workOrderId: string;
    status: WorkOrderStatus;
    assignedMemberId?: string;
    estimatedCost?: string;
    chargedTo: WorkOrderChargedTo;
  }) => void;
  onQuickStatus: (workOrderId: string, status: WorkOrderStatus) => void;
  onRequestComplete: (order: WorkOrderViewItem) => void;
  onRequestReview: (order: WorkOrderViewItem) => void;
}

function buildWhatsAppHref(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/[^\d]/g, "");
  if (digits.length < 7) return null;
  return `https://wa.me/${digits}`;
}

export function WorkOrderDetailModal({
  order,
  open,
  onClose,
  members,
  canWrite,
  organizationTimezone,
  isPending,
  error,
  onClearError,
  onSaveAssignmentAndBudget,
  onQuickStatus,
  onRequestComplete,
  onRequestReview,
}: WorkOrderDetailModalProps) {
  const [assignedMemberId, setAssignedMemberId] = useState(
    order?.assignedMemberId ?? ""
  );
  const [estimatedCost, setEstimatedCost] = useState(
    order?.estimatedCost !== null && order?.estimatedCost !== undefined
      ? String(order.estimatedCost)
      : ""
  );
  const [chargedTo, setChargedTo] = useState<WorkOrderChargedTo>(
    order?.chargedTo ?? "owner"
  );

  if (!open || !order) return null;

  const statusMeta = WORK_ORDER_STATUS_META[order.status];
  const priorityMeta = WORK_ORDER_PRIORITY_META[order.priority];
  const selectedMember =
    members.find((m) => m.id === assignedMemberId) ?? null;
  const techUserId = selectedMember?.userId ?? order.assignedMemberUserId;
  const techPhone = selectedMember?.phone ?? order.assignedMemberPhone;
  const techWaHref = buildWhatsAppHref(techPhone);
  const reporterWaHref = buildWhatsAppHref(order.reportedByPhone);

  const isActive =
    order.status === "open" ||
    order.status === "scheduled" ||
    order.status === "in_progress";

  const hasChanges =
    assignedMemberId !== (order.assignedMemberId ?? "") ||
    chargedTo !== order.chargedTo ||
    estimatedCost.trim() !==
      (order.estimatedCost !== null ? String(order.estimatedCost) : "");

  const accountingLabel = order.settledInEntryId
    ? "Liquidado al propietario"
    : order.financialEntryStatus === "paid"
      ? "Pagado en Facturación"
      : order.financialEntryStatus === "pending"
        ? "Registrado en caja (pendiente)"
        : order.status === "completed" && (order.actualCost ?? 0) > 0
          ? "Pendiente de liquidar"
          : "Sin asiento en caja todavía";

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={order.title}
      subtitle={`${WORK_ORDER_CATEGORY_LABELS[order.category]} · Creada el ${formatDateTimeInTimezone(
        order.createdAt,
        organizationTimezone
      )}`}
      maxWidth="2xl"
      preventClose={isPending}
    >
      <div className="space-y-4">
        {error ? (
          <InlineAlert variant="error" message={error} onDismiss={onClearError} />
        ) : null}

        {/* Badges de estado y prioridad */}
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
              statusMeta.badgeClass
            )}
          >
            {statusMeta.label}
          </span>
          <span
            className={cn(
              "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
              priorityMeta.badgeClass
            )}
          >
            Prioridad: {priorityMeta.label}
          </span>
          <Badge variant="neutral">
            Cargo a: {CHARGED_TO_LABELS[order.chargedTo]}
          </Badge>
          {order.scheduledFor ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
              <CalendarClock className="h-3 w-3 text-emerald-500" />
              {formatDateTimeInTimezone(order.scheduledFor, organizationTimezone)}
            </span>
          ) : null}
        </div>

        {/* Propiedad e inquilino que reportó */}
        <InsetTile padding="md" className="space-y-2.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                <Building2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                <span className="truncate">{order.propertyTitle}</span>
              </p>
              {order.propertyAddress ? (
                <p className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                  <span>
                    {order.propertyAddress}
                    {order.propertyNeighborhood
                      ? ` · ${order.propertyNeighborhood}`
                      : ""}
                  </span>
                </p>
              ) : null}
            </div>
            <Link
              href={`/properties?propertyId=${order.propertyId}`}
              prefetch
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
            >
              Ver propiedad
              <ArrowUpRight className="h-3 w-3" />
            </Link>
          </div>

          {order.description ? (
            <div className="rounded-xl bg-[var(--bg-surface)] px-3 py-2.5 text-xs leading-relaxed text-[var(--text-secondary)] ring-1 ring-inset ring-[var(--border-subtle)]">
              {order.description}
            </div>
          ) : null}

          {order.reportedByName ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2 text-xs">
              <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                <User className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                Reportó:{" "}
                <strong className="text-[var(--text-primary)]">
                  {order.reportedByName}
                </strong>
              </span>
              {order.reportedByPhone ? (
                <div className="flex items-center gap-1.5">
                  {sanitizeTelHref(order.reportedByPhone) ? (
                    <a
                      href={sanitizeTelHref(order.reportedByPhone)!}
                      className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <Phone className="h-3 w-3 text-emerald-500" />
                      Llamar
                    </a>
                  ) : null}
                  {reporterWaHref ? (
                    <a
                      href={reporterWaHref}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-7 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                    >
                      <MessageCircle className="h-3 w-3" />
                      WhatsApp inquilino
                    </a>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </InsetTile>

        {/* Profesional / Técnico asignado + Chat externo e interno */}
        <InsetTile padding="md" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <Wrench className="h-3.5 w-3.5 text-emerald-500" />
              Profesional / Técnico asignado
            </p>
            {order.assignedMemberSpecialty ? (
              <span className="text-[11px] text-[var(--text-secondary)]">
                {order.assignedMemberSpecialty}
              </span>
            ) : null}
          </div>

          {canWrite && isActive ? (
            <select
              aria-label="Asignar profesional o técnico"
              value={assignedMemberId}
              disabled={isPending}
              onChange={(e) => setAssignedMemberId(e.target.value)}
              className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
            >
              <option value="">Sin asignar todavía</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                  {m.secondary ? ` · ${m.secondary}` : ""}
                </option>
              ))}
            </select>
          ) : (
            <p className="text-xs font-semibold text-[var(--text-primary)]">
              {order.assignedMemberName ?? "Sin técnico asignado"}
            </p>
          )}

          {/* Botones directos para comunicarse con el técnico (canal externo + chat interno de Gest) */}
          {techUserId || techPhone ? (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {techUserId ? (
                <Link
                  href={`/team?dm=${techUserId}`}
                  prefetch
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-emerald-600 px-3 text-xs font-semibold text-white transition-all hover:bg-emerald-500 active:scale-[0.97] dark:bg-emerald-400 dark:text-[#090A0A] dark:hover:bg-emerald-300"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  Chat interno en Gest
                </Link>
              ) : null}

              {techWaHref ? (
                <a
                  href={techWaHref}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:border-emerald-400/25 dark:text-emerald-300"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  WhatsApp técnico
                </a>
              ) : null}

              {sanitizeTelHref(techPhone) ? (
                <a
                  href={sanitizeTelHref(techPhone)!}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <Phone className="h-3.5 w-3.5 text-emerald-500" />
                  {techPhone}
                </a>
              ) : null}
            </div>
          ) : (
            <p className="text-[11px] text-[var(--text-muted)]">
              Asigna un técnico para habilitar el chat interno y contacto directo.
            </p>
          )}
        </InsetTile>

        {/* Control de presupuesto y paso a caja */}
        <InsetTile padding="md" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <Receipt className="h-3.5 w-3.5 text-emerald-500" />
              Presupuesto y paso a caja ({order.currency})
            </p>
            <Link
              href="/billing"
              prefetch
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
            >
              Ver en Facturación
              <ArrowUpRight className="h-3 w-3" />
            </Link>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <span className="block text-[11px] text-[var(--text-muted)]">
                Presupuesto estimado
              </span>
              {canWrite && isActive ? (
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={estimatedCost}
                  disabled={isPending}
                  onChange={(e) => setEstimatedCost(e.target.value)}
                  placeholder="0"
                  className="h-9 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 font-mono text-xs tabular-nums text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
                />
              ) : (
                <p className="font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                  {order.estimatedCost !== null
                    ? formatMoney(order.estimatedCost, order.currency)
                    : "Sin estimar"}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <span className="block text-[11px] text-[var(--text-muted)]">
                Costo final real
              </span>
              <p className="font-mono text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                {order.actualCost !== null
                  ? formatMoney(order.actualCost, order.currency)
                  : "Pendiente de cierre"}
              </p>
            </div>

            <div className="space-y-1">
              <span className="block text-[11px] text-[var(--text-muted)]">
                Se imputa a
              </span>
              {canWrite && isActive ? (
                <select
                  aria-label="Cargo contable"
                  value={chargedTo}
                  disabled={isPending}
                  onChange={(e) =>
                    setChargedTo(e.target.value as WorkOrderChargedTo)
                  }
                  className="h-9 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
                >
                  <option value="owner">Propietario (se descuenta al liquidar)</option>
                  <option value="tenant">Inquilino</option>
                  <option value="agency">Inmobiliaria</option>
                </select>
              ) : (
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  {CHARGED_TO_LABELS[order.chargedTo]}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-surface)] px-3 py-2 text-[11px] ring-1 ring-inset ring-[var(--border-subtle)]">
            <span className="text-[var(--text-secondary)]">
              Estado contable:{" "}
              <strong className="text-[var(--text-primary)]">
                {accountingLabel}
              </strong>
            </span>
            {canWrite && isActive && hasChanges ? (
              <Button
                variant="secondary"
                size="sm"
                isPending={isPending}
                pendingLabel="Guardando..."
                onClick={() =>
                  onSaveAssignmentAndBudget({
                    workOrderId: order.id,
                    status: order.status,
                    assignedMemberId: assignedMemberId || undefined,
                    estimatedCost: estimatedCost.trim() || undefined,
                    chargedTo,
                  })
                }
              >
                <Save className="h-3.5 w-3.5" />
                Guardar cambios
              </Button>
            ) : null}
          </div>
        </InsetTile>

        {/* Encuesta del inquilino (si existe) */}
        {order.reviewScore !== null ? (
          <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.08] p-4 dark:border-amber-400/25">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                <Star className="h-4 w-4 fill-amber-400 text-amber-500" />
                Devolución del inquilino: {order.reviewScore}/10
              </span>
              {order.reviewRespondedAt ? (
                <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                  {formatDateTimeInTimezone(
                    order.reviewRespondedAt,
                    organizationTimezone
                  )}
                </span>
              ) : null}
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[var(--text-primary)]">
              {order.reviewComment || "El inquilino calificó sin comentarios adicionales."}
            </p>
          </div>
        ) : null}

        {/* Barra de acciones operativas */}
        {canWrite ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-4">
            <div className="flex flex-wrap items-center gap-2">
              {order.status === "open" ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={isPending}
                  onClick={() => onQuickStatus(order.id, "scheduled")}
                >
                  Marcar programada
                </Button>
              ) : null}

              {order.status === "open" || order.status === "scheduled" ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={isPending}
                  onClick={() => onQuickStatus(order.id, "in_progress")}
                >
                  Iniciar trabajo
                </Button>
              ) : null}

              {isActive ? (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={isPending}
                  onClick={() => onRequestComplete(order)}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Resolver y pasar a caja
                </Button>
              ) : null}

              {order.status === "completed" &&
              order.assignedMemberId &&
              order.reviewScore === null ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={isPending}
                  onClick={() => onRequestReview(order)}
                >
                  <Star className="h-3.5 w-3.5 text-amber-500" />
                  Registrar encuesta del inquilino (1–10)
                </Button>
              ) : null}
            </div>

            {isActive ? (
              <Button
                variant="danger"
                size="sm"
                disabled={isPending}
                onClick={() => onQuickStatus(order.id, "canceled")}
              >
                <XCircle className="h-3.5 w-3.5" />
                Cancelar orden
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
