"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  Bell,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Loader2,
  Pencil,
  Phone,
  Send,
  User,
  Wrench,
  XCircle,
} from "lucide-react";
import type { CalendarEventStatus } from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import {
  extractIsoDateInTimezone,
  extractTimeInTimezone,
  formatDateTimeInTimezone,
} from "@/shared/lib/dates";
import { InlineAlert, InsetTile, Modal, useToast } from "@/shared/ui";
import {
  sendCalendarEventReminderAction,
  updateCalendarEventStatusAction,
} from "../actions";
import {
  CALENDAR_EVENT_TYPE_META,
  CALENDAR_STATUS_BADGE_CLASSES,
  CALENDAR_STATUS_LABELS,
  formatDayHeadingEs,
  getContextualActionsForEventType,
  type CalendarEventViewItem,
} from "../domain";

interface CalendarEventDetailModalProps {
  event: CalendarEventViewItem;
  organizationTimezone: string;
  canWrite: boolean;
  onClose: () => void;
  onEdit: (event: CalendarEventViewItem) => void;
  onMutated: () => void;
}

export function CalendarEventDetailModal({
  event,
  organizationTimezone,
  canWrite,
  onClose,
  onEdit,
  onMutated,
}: CalendarEventDetailModalProps) {
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [isMutating, startTransition] = useTransition();
  const [sendingReminder, setSendingReminder] = useState(false);

  const typeMeta = CALENDAR_EVENT_TYPE_META[event.eventType];
  const actions = getContextualActionsForEventType(event.eventType);
  const isClosed = event.status === "canceled" || event.status === "completed";

  const dateIso = extractIsoDateInTimezone(event.startAt, organizationTimezone);
  const startLabel = extractTimeInTimezone(event.startAt, organizationTimezone);
  const endLabel = extractTimeInTimezone(event.endAt, organizationTimezone);
  const dayHeading = formatDayHeadingEs(dateIso);

  const leaseHref = event.propertyId
    ? `/leases?propertyId=${encodeURIComponent(event.propertyId)}`
    : "/leases";
  const workOrderHref = event.workOrderId
    ? `/maintenance?workOrderId=${encodeURIComponent(event.workOrderId)}`
    : "/maintenance";

  function handleStatus(nextStatus: CalendarEventStatus, successMsg: string) {
    if (isMutating || sendingReminder) return;
    setError(null);
    startTransition(async () => {
      const res = await updateCalendarEventStatusAction({
        eventId: event.id,
        status: nextStatus,
      });
      if (!res.ok) {
        setError(res.error ?? "No se pudo actualizar el estado del evento.");
        return;
      }
      toast.success(successMsg);
      onMutated();
      onClose();
    });
  }

  async function handleSendReminder() {
    if (sendingReminder || isMutating) return;
    setError(null);
    setSendingReminder(true);
    try {
      const res = await sendCalendarEventReminderAction(event.id);
      if (!res.ok || !res.data) {
        const msg = res.error ?? "No se pudo enviar el recordatorio.";
        setError(msg);
        toast.error("Recordatorio no enviado", msg);
        return;
      }

      if (res.data.sent) {
        toast.success("Recordatorio enviado", res.data.notice);
        onMutated();
      } else {
        toast.info("Recordatorio no enviado", res.data.notice);
        setError(res.data.notice);
      }
    } catch {
      const fallback = "Ocurrió un error inesperado al intentar enviar el recordatorio.";
      setError(fallback);
      toast.error("Error de envío", fallback);
    } finally {
      setSendingReminder(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={event.title}
      subtitle={`${dayHeading} · ${startLabel} – ${endLabel}`}
      maxWidth="lg"
      preventClose={isMutating || sendingReminder}
    >
      <div className="space-y-4">
        {/* Badges superiores */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
                typeMeta.badgeClass
              )}
            >
              <span className={cn("h-1.5 w-1.5 rounded-full", typeMeta.dotClass)} />
              {typeMeta.label}
            </span>
            <span
              className={cn(
                "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium",
                CALENDAR_STATUS_BADGE_CLASSES[event.status]
              )}
            >
              {CALENDAR_STATUS_LABELS[event.status]}
            </span>
          </div>

          {canWrite ? (
            <button
              type="button"
              onClick={() => onEdit(event)}
              disabled={isMutating || sendingReminder}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <Pencil className="h-3.5 w-3.5" />
              Editar
            </button>
          ) : null}
        </div>

        {/* Detalles clave */}
        <div className="grid gap-3 sm:grid-cols-2">
          <InsetTile className="space-y-1.5 p-3.5">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
              Horario y responsable
            </p>
            <div className="flex items-center gap-2 text-xs font-semibold tabular-nums text-[var(--text-primary)]">
              <Clock className="h-3.5 w-3.5 text-emerald-500" />
              <span>
                {startLabel} – {endLabel}
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <User className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              <span className="truncate">
                {event.assignedAgentName ?? "Sin responsable asignado"}
              </span>
            </div>
          </InsetTile>

          <InsetTile className="space-y-1.5 p-3.5">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
              Vínculos
            </p>
            {event.propertyTitle ? (
              event.propertyId ? (
                <Link
                  href={`/properties?propertyId=${encodeURIComponent(event.propertyId)}`}
                  className="flex items-center gap-1.5 text-xs font-medium text-emerald-600 hover:underline dark:text-emerald-400"
                >
                  <Building2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{event.propertyTitle}</span>
                  <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
                </Link>
              ) : (
                <div className="flex items-center gap-1.5 text-xs text-[var(--text-primary)]">
                  <Building2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                  <span className="truncate">{event.propertyTitle}</span>
                </div>
              )
            ) : (
              <p className="text-xs text-[var(--text-muted)]">Sin propiedad vinculada</p>
            )}

            {event.contactName ? (
              <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                <Phone className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                <span className="truncate">
                  {event.contactName}
                  {event.contactPhone ? ` · ${event.contactPhone}` : ""}
                </span>
              </div>
            ) : (
              <p className="text-xs text-[var(--text-muted)]">Sin contacto vinculado</p>
            )}
          </InsetTile>
        </div>

        {event.description ? (
          <InsetTile className="p-3.5">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
              Notas
            </p>
            <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-[var(--text-secondary)]">
              {event.description}
            </p>
          </InsetTile>
        ) : null}

        {/* Estado del recordatorio 24h (solo relevante para visitas/reuniones o si está habilitado) */}
        {event.eventType === "showing" ||
        event.eventType === "meeting" ||
        event.reminder24hEnabled ? (
          <div className="flex items-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
            <Bell className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
            <span>
              {event.reminder24hSentAt
                ? `Recordatorio enviado el ${formatDateTimeInTimezone(
                    event.reminder24hSentAt,
                    organizationTimezone
                  )}`
                : event.reminder24hEnabled
                  ? "Aviso automático 24h antes programado."
                  : "Aviso automático 24h desactivado."}
            </span>
          </div>
        ) : null}

        {error ? (
          <InlineAlert
            variant="error"
            message={error}
            onDismiss={() => setError(null)}
          />
        ) : null}

        {/* Acciones contextuales según tipo de evento */}
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-4">
          {actions.includes("send_reminder") && canWrite && !isClosed ? (
            <button
              type="button"
              onClick={() => void handleSendReminder()}
              disabled={sendingReminder || isMutating || !event.contactId}
              title={
                !event.contactId
                  ? "Vincula un contacto con teléfono para enviar un recordatorio"
                  : "Enviar recordatorio por WhatsApp"
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-50 dark:border-emerald-400/25 dark:text-emerald-300"
            >
              {sendingReminder ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Enviar recordatorio
            </button>
          ) : null}

          {actions.includes("confirm_meeting") &&
          canWrite &&
          event.status === "scheduled" ? (
            <button
              type="button"
              disabled={isMutating || sendingReminder}
              onClick={() =>
                handleStatus("confirmed", "Reunión confirmada correctamente.")
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-500 px-3.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Confirmar reunión
            </button>
          ) : null}

          {actions.includes("reschedule") && canWrite && !isClosed ? (
            <button
              type="button"
              disabled={isMutating || sendingReminder}
              onClick={() => onEdit(event)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              <CalendarClock className="h-3.5 w-3.5" />
              Reprogramar
            </button>
          ) : null}

          {actions.includes("cancel_meeting") && canWrite && !isClosed ? (
            <button
              type="button"
              disabled={isMutating || sendingReminder}
              onClick={() =>
                handleStatus("canceled", "Reunión marcada como suspendida.")
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-red-500/25 bg-red-500/[0.06] px-3.5 text-xs font-medium text-red-600 transition-colors hover:bg-red-500/15 disabled:opacity-50 dark:text-red-400"
            >
              <XCircle className="h-3.5 w-3.5" />
              Suspender reunión
            </button>
          ) : null}

          {actions.includes("open_lease") ? (
            <Link
              href={leaseHref}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-3.5 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-500/20 dark:border-amber-400/25 dark:text-amber-300"
            >
              <FileText className="h-3.5 w-3.5" />
              Ver contrato / alquiler
            </Link>
          ) : null}

          {actions.includes("mark_handled") && canWrite && !isClosed ? (
            <button
              type="button"
              disabled={isMutating || sendingReminder}
              onClick={() =>
                handleStatus("completed", "Vencimiento marcado como gestionado.")
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-500 px-3.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Marcar gestionado
            </button>
          ) : null}

          {actions.includes("open_work_order") ? (
            <Link
              href={workOrderHref}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-violet-500/30 bg-violet-500/10 px-3.5 text-xs font-semibold text-violet-800 transition-colors hover:bg-violet-500/20 dark:border-violet-400/25 dark:text-violet-300"
            >
              <Wrench className="h-3.5 w-3.5" />
              Ver orden de trabajo
            </Link>
          ) : null}

          {actions.includes("mark_resolved") && canWrite && !isClosed ? (
            <button
              type="button"
              disabled={isMutating || sendingReminder}
              onClick={() =>
                handleStatus("completed", "Mantenimiento marcado como resuelto.")
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-500 px-3.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Marcar resuelto
            </button>
          ) : null}

          {actions.includes("complete") && canWrite && !isClosed ? (
            <button
              type="button"
              disabled={isMutating || sendingReminder}
              onClick={() =>
                handleStatus("completed", "Evento marcado como completado.")
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-500 px-3.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Completar
            </button>
          ) : null}

          {actions.includes("cancel") && canWrite && !isClosed ? (
            <button
              type="button"
              disabled={isMutating || sendingReminder}
              onClick={() =>
                handleStatus("canceled", "Evento marcado como suspendido.")
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-red-500/25 bg-red-500/[0.06] px-3.5 text-xs font-medium text-red-600 transition-colors hover:bg-red-500/15 disabled:opacity-50 dark:text-red-400"
            >
              <XCircle className="h-3.5 w-3.5" />
              Suspender
            </button>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
