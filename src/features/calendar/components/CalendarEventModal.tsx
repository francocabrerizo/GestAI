"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, AlertTriangle, Bell, Loader2, X } from "lucide-react";
import type {
  CalendarEventStatus,
  CalendarEventType,
} from "@/shared/db/types";
import {
  extractIsoDateInTimezone,
  extractTimeInTimezone,
  formatDateTimeInTimezone,
} from "@/shared/lib/dates";
import {
  createCalendarEventAction,
  updateCalendarEventAction,
} from "../actions";
import {
  CALENDAR_EVENT_TYPE_META,
  CALENDAR_STATUS_LABELS,
  type CalendarEventViewItem,
  type CalendarOptionItem,
} from "../domain";
import type { CalendarConflictSummary } from "../repository";

interface CalendarEventModalProps {
  event: CalendarEventViewItem | null;
  defaultDateIso: string;
  organizationTimezone: string;
  initialDealId?: string;
  initialContactId?: string;
  initialPropertyId?: string;
  currentUserId: string;
  properties: CalendarOptionItem[];
  contacts: CalendarOptionItem[];
  deals: CalendarOptionItem[];
  agents: CalendarOptionItem[];
  onClose: () => void;
}

export function CalendarEventModal({
  event,
  defaultDateIso,
  organizationTimezone,
  initialDealId,
  initialContactId,
  initialPropertyId,
  currentUserId,
  properties,
  contacts,
  deals,
  agents,
  onClose,
}: CalendarEventModalProps) {
  const router = useRouter();
  const isEditing = Boolean(event);

  const preselectedDeal = initialDealId
    ? deals.find((d) => d.id === initialDealId)
    : undefined;

  const [title, setTitle] = useState(
    event?.title ??
      (preselectedDeal ? `Visita — ${preselectedDeal.label}` : "")
  );
  const [description, setDescription] = useState(event?.description ?? "");
  const [eventType, setEventType] = useState<CalendarEventType>(
    event?.eventType ?? "showing"
  );
  const [status, setStatus] = useState<CalendarEventStatus>(
    event?.status ?? "scheduled"
  );
  const [date, setDate] = useState(
    event
      ? extractIsoDateInTimezone(event.startAt, organizationTimezone)
      : defaultDateIso
  );
  const [startTime, setStartTime] = useState(
    event
      ? extractTimeInTimezone(event.startAt, organizationTimezone)
      : "10:00"
  );
  const [endTime, setEndTime] = useState(
    event ? extractTimeInTimezone(event.endAt, organizationTimezone) : "11:00"
  );
  const [assignedTo, setAssignedTo] = useState(
    event?.assignedTo ?? preselectedDeal?.assignedTo ?? currentUserId
  );
  const [propertyId, setPropertyId] = useState(
    event?.propertyId ?? preselectedDeal?.propertyId ?? initialPropertyId ?? ""
  );
  const [contactId, setContactId] = useState(
    event?.contactId ?? preselectedDeal?.contactId ?? initialContactId ?? ""
  );
  const [dealId, setDealId] = useState(event?.dealId ?? initialDealId ?? "");
  const [reminder24hEnabled, setReminder24hEnabled] = useState(
    event?.reminder24hEnabled ?? true
  );
  const [syncToDailySchedule, setSyncToDailySchedule] = useState(!isEditing);
  const [conflicts, setConflicts] = useState<CalendarConflictSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleDealChange(nextDealId: string) {
    setDealId(nextDealId);
    const matched = deals.find((d) => d.id === nextDealId);
    if (matched) {
      if (!contactId && matched.contactId) setContactId(matched.contactId);
      if (!propertyId && matched.propertyId) setPropertyId(matched.propertyId);
      if (!title.trim()) setTitle(`Visita — ${matched.label}`);
    }
  }

  function submitEvent(allowOverlap: boolean) {
    setError(null);
    startTransition(async () => {
      if (event) {
        const res = await updateCalendarEventAction({
          eventId: event.id,
          title,
          description,
          eventType,
          status,
          date,
          startTime,
          endTime,
          assignedTo: assignedTo || undefined,
          propertyId: propertyId || undefined,
          contactId: contactId || undefined,
          dealId: dealId || undefined,
          reminder24hEnabled,
          syncToDailySchedule: false,
          allowOverlap,
        });

        if (!res.ok) {
          setConflicts(res.conflicts ?? []);
          setError(res.error ?? "No se pudo actualizar el evento.");
          return;
        }
      } else {
        const res = await createCalendarEventAction({
          title,
          description,
          eventType,
          date,
          startTime,
          endTime,
          assignedTo: assignedTo || undefined,
          propertyId: propertyId || undefined,
          contactId: contactId || undefined,
          dealId: dealId || undefined,
          reminder24hEnabled,
          syncToDailySchedule,
          allowOverlap,
        });

        if (!res.ok) {
          setConflicts(res.conflicts ?? []);
          setError(res.error ?? "No se pudo crear el evento.");
          return;
        }
      }

      router.refresh();
      onClose();
    });
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    submitEvent(false);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-zinc-200/80 bg-white p-6 shadow-2xl dark:border-white/[0.08] dark:bg-[#111313]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
              {isEditing ? "Editar evento" : "Nuevo evento en calendario"}
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Si agendas una visita vinculada a una oportunidad en etapa
              &quot;Calificados IA&quot;, avanzará automáticamente a
              &quot;Visita pendiente&quot;.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200/80 text-zinc-500 hover:text-zinc-900 dark:border-white/[0.08] dark:text-zinc-400 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Título *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej. Visita Depto Av. Libertador 2400"
              className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Tipo de evento
              </label>
              <select
                value={eventType}
                onChange={(e) =>
                  setEventType(e.target.value as CalendarEventType)
                }
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                {(
                  Object.keys(CALENDAR_EVENT_TYPE_META) as CalendarEventType[]
                ).map((k) => (
                  <option key={k} value={k}>
                    {CALENDAR_EVENT_TYPE_META[k].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Responsable
              </label>
              <select
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </div>

            {isEditing ? (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Estado
                </label>
                <select
                  value={status}
                  onChange={(e) =>
                    setStatus(e.target.value as CalendarEventStatus)
                  }
                  className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                >
                  {(
                    Object.keys(CALENDAR_STATUS_LABELS) as CalendarEventStatus[]
                  ).map((st) => (
                    <option key={st} value={st}>
                      {CALENDAR_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Oportunidad (Embudo)
                </label>
                <select
                  value={dealId}
                  onChange={(e) => handleDealChange(e.target.value)}
                  className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                >
                  <option value="">Ninguna</option>
                  {deals.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Fecha *
              </label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-xs text-zinc-900 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Inicio *
              </label>
              <input
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-xs text-zinc-900 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Fin *
              </label>
              <input
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-xs text-zinc-900 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Propiedad relacionada
              </label>
              <select
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="">Sin propiedad</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Contacto / Lead
              </label>
              <select
                value={contactId}
                onChange={(e) => setContactId(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="">Sin contacto</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                    {c.secondary ? ` (${c.secondary})` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Notas o instrucciones
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ej. Retirar llaves en portería, confirmar presencia por WhatsApp..."
              className="w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 py-2.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
            />
          </div>

          <div className="space-y-2 rounded-2xl border border-zinc-200/70 bg-[#F7F9F8]/70 p-3.5 dark:border-white/[0.06] dark:bg-[#090A0A]/60">
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-zinc-800 dark:text-zinc-200">
              <input
                type="checkbox"
                checked={reminder24hEnabled}
                onChange={(e) => setReminder24hEnabled(e.target.checked)}
                className="h-4 w-4 rounded accent-emerald-500"
              />
              <Bell className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
              <span>
                Programar aviso automático 24 horas antes para confirmar
                presencia del lead
              </span>
            </label>

            {!isEditing ? (
              <label className="flex cursor-pointer items-center gap-2.5 text-xs text-zinc-700 dark:text-zinc-300">
                <input
                  type="checkbox"
                  checked={syncToDailySchedule}
                  onChange={(e) => setSyncToDailySchedule(e.target.checked)}
                  className="h-4 w-4 rounded accent-emerald-500"
                />
                <span>
                  Añadir también al Cronograma diario del Dashboard si el evento
                  es hoy
                </span>
              </label>
            ) : null}
          </div>

          {conflicts.length > 0 ? (
            <div className="space-y-2 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs text-amber-900 dark:text-amber-200">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <div>
                  <p className="font-semibold">
                    Conflicto de horario detectado en la agenda del responsable:
                  </p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {conflicts.map((c) => (
                      <li key={c.id}>
                        {c.title} (
                        {formatDateTimeInTimezone(
                          c.startAt,
                          organizationTimezone
                        )}
                        )
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => submitEvent(true)}
                  className="rounded-full border border-amber-600/40 bg-amber-500/20 px-3 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-500/30 dark:text-amber-200"
                >
                  Guardar igualmente con superposición
                </button>
              </div>
            </div>
          ) : null}

          {error && conflicts.length === 0 ? (
            <div className="flex items-center gap-2 rounded-2xl border border-red-500/25 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isPending}
              className="h-10 rounded-full border border-zinc-200/80 px-4 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-white/[0.08] dark:text-zinc-300 dark:hover:bg-white/[0.06]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isPending || title.trim().length < 2}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-emerald-500 px-5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
            >
              {isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {isEditing ? "Guardar cambios" : "Agendar evento"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
