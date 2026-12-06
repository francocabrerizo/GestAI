"use client";

import {
  useCallback,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  Building2,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  Loader2,
  Plus,
  Sparkles,
  User,
  XCircle,
} from "lucide-react";
import type {
  CalendarEventStatus,
  CalendarEventType,
} from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { openGestAiCopilot } from "@/shared/lib/copilot-events";
import {
  extractIsoDateInTimezone,
  extractTimeInTimezone,
  formatDateTimeInTimezone,
} from "@/shared/lib/dates";
import { InlineAlert } from "@/shared/ui";
import {
  getCalendarMonthEventsAction,
  updateCalendarEventStatusAction,
} from "../actions";
import {
  buildMonthGrid,
  CALENDAR_EVENT_TYPE_META,
  CALENDAR_STATUS_LABELS,
  formatMonthHeadingEs,
  type CalendarEventViewItem,
  type CalendarWorkspaceData,
} from "../domain";
import { CalendarEventModal } from "./CalendarEventModal";

interface CalendarClientViewProps {
  data: CalendarWorkspaceData;
  canUseAi: boolean;
  initialDealId?: string;
  initialContactId?: string;
  initialPropertyId?: string;
}

const WEEKDAYS_ES = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

export function CalendarClientView({
  data,
  canUseAi,
  initialDealId,
  initialContactId,
  initialPropertyId,
}: CalendarClientViewProps) {
  const router = useRouter();
  const [initialNowMs] = useState(() => Date.now());
  const [todayYear, todayMonth] = data.todayIso.split("-").map(Number);
  const initialYear = todayYear || 2026;
  const initialMonth = (todayMonth || 1) - 1;
  const [viewYear, setViewYear] = useState(initialYear);
  const [viewMonth, setViewMonth] = useState(initialMonth);
  const [loadedMonthState, setLoadedMonthState] = useState<{
    key: string;
    baseEventsRef: CalendarEventViewItem[];
    events: CalendarEventViewItem[];
  } | null>(null);
  const [isLoadingMonth, setIsLoadingMonth] = useState(false);
  const [selectedIsoDate, setSelectedIsoDate] = useState(data.todayIso);
  const [typeFilter, setTypeFilter] = useState<CalendarEventType | "all">(
    "all"
  );
  const [modalOpen, setModalOpen] = useState(
    data.canWrite &&
      Boolean(initialDealId || initialContactId || initialPropertyId)
  );
  const [editingEvent, setEditingEvent] =
    useState<CalendarEventViewItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isMutating, startTransition] = useTransition();
  const loadSeqRef = useRef(0);

  const loadMonthEvents = useCallback(
    async (year: number, monthIndex: number) => {
      const seq = ++loadSeqRef.current;
      setIsLoadingMonth(true);
      setError(null);
      try {
        const res = await getCalendarMonthEventsAction({ year, monthIndex });
        if (seq !== loadSeqRef.current) return;
        if (!res.ok || !res.data) {
          setError(res.error ?? "No se pudieron cargar los eventos del mes.");
          return;
        }
        setLoadedMonthState({
          key: `${year}-${monthIndex}`,
          baseEventsRef: data.events,
          events: res.data,
        });
      } catch {
        if (seq === loadSeqRef.current) {
          setError("No se pudieron cargar los eventos del mes.");
        }
      } finally {
        if (seq === loadSeqRef.current) {
          setIsLoadingMonth(false);
        }
      }
    },
    [data.events]
  );

  const currentMonthKey = `${viewYear}-${viewMonth}`;
  const isInitialMonth = viewYear === initialYear && viewMonth === initialMonth;
  const monthEvents = useMemo(() => {
    if (
      loadedMonthState &&
      loadedMonthState.key === currentMonthKey &&
      (!isInitialMonth || loadedMonthState.baseEventsRef === data.events)
    ) {
      return loadedMonthState.events;
    }
    return isInitialMonth ? data.events : [];
  }, [loadedMonthState, currentMonthKey, isInitialMonth, data.events]);

  const monthCells = useMemo(
    () => buildMonthGrid(viewYear, viewMonth, data.todayIso),
    [viewYear, viewMonth, data.todayIso]
  );

  const filteredEvents = useMemo(() => {
    return monthEvents.filter((ev) => {
      if (typeFilter !== "all" && ev.eventType !== typeFilter) return false;
      return true;
    });
  }, [monthEvents, typeFilter]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEventViewItem[]>();
    for (const ev of filteredEvents) {
      const iso = extractIsoDateInTimezone(
        ev.startAt,
        data.organizationTimezone
      );
      const list = map.get(iso) ?? [];
      list.push(ev);
      map.set(iso, list);
    }
    return map;
  }, [filteredEvents, data.organizationTimezone]);

  const selectedDayEvents = useMemo(
    () => eventsByDate.get(selectedIsoDate) ?? [],
    [eventsByDate, selectedIsoDate]
  );

  const upcomingCount = useMemo(() => {
    return monthEvents.filter(
      (ev) =>
        (ev.status === "scheduled" || ev.status === "confirmed") &&
        new Date(ev.startAt).getTime() >= initialNowMs
    ).length;
  }, [monthEvents, initialNowMs]);

  function navigateToMonth(nextYear: number, nextMonth: number) {
    setViewYear(nextYear);
    setViewMonth(nextMonth);
    void loadMonthEvents(nextYear, nextMonth);
  }

  function goPrevMonth() {
    if (viewMonth === 0) {
      navigateToMonth(viewYear - 1, 11);
    } else {
      navigateToMonth(viewYear, viewMonth - 1);
    }
  }

  function goNextMonth() {
    if (viewMonth === 11) {
      navigateToMonth(viewYear + 1, 0);
    } else {
      navigateToMonth(viewYear, viewMonth + 1);
    }
  }

  function goToday() {
    const [y, m] = data.todayIso.split("-").map(Number);
    if (y && m) {
      navigateToMonth(y, m - 1);
    }
    setSelectedIsoDate(data.todayIso);
  }

  function handleStatusChange(
    eventId: string,
    status: CalendarEventStatus
  ) {
    if (isMutating) return;
    setError(null);
    startTransition(async () => {
      const res = await updateCalendarEventStatusAction({ eventId, status });
      if (!res.ok) {
        setError(res.error ?? "No se pudo actualizar el estado.");
        return;
      }
      router.refresh();
      void loadMonthEvents(viewYear, viewMonth);
    });
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            Calendario
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Vista mes a mes de visitas, vencimientos y reuniones con detección
            de conflictos y aviso automático 24h antes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canUseAi ? (
            <button
              type="button"
              onClick={() =>
                openGestAiCopilot(
                  `Revisa mi disponibilidad para el ${selectedIsoDate} y propón una nueva visita con aviso 24h.`
                )
              }
              className="inline-flex h-10 items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Proponer con Gest AI
            </button>
          ) : null}

          {data.canWrite ? (
            <button
              type="button"
              onClick={() => {
                setEditingEvent(null);
                setModalOpen(true);
              }}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
            >
              <Plus className="h-4 w-4" />
              Agendar evento
            </button>
          ) : null}
        </div>
      </header>

      {/* Filter pills & Month controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-zinc-200/70 bg-white px-4 py-3 dark:border-white/[0.06] dark:bg-[#111313]">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={goPrevMonth}
            aria-label="Mes anterior"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200/80 text-zinc-600 hover:bg-zinc-100 dark:border-white/[0.08] dark:text-zinc-300 dark:hover:bg-white/[0.06]"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <h2 className="inline-flex min-w-[160px] items-center justify-center gap-1.5 text-center text-sm font-semibold text-zinc-950 dark:text-zinc-100">
            {formatMonthHeadingEs(viewYear, viewMonth)}
            {isLoadingMonth ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-500" />
            ) : null}
          </h2>
          <button
            type="button"
            onClick={goNextMonth}
            aria-label="Mes siguiente"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200/80 text-zinc-600 hover:bg-zinc-100 dark:border-white/[0.08] dark:text-zinc-300 dark:hover:bg-white/[0.06]"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={goToday}
            className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-500/20 dark:border-emerald-400/25 dark:text-emerald-300"
          >
            Hoy
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTypeFilter("all")}
            className={cn(
              "rounded-full px-3 py-1 text-xs font-medium transition-colors",
              typeFilter === "all"
                ? "bg-emerald-500 text-zinc-950"
                : "border border-zinc-200/80 text-zinc-600 hover:text-zinc-950 dark:border-white/[0.08] dark:text-zinc-400 dark:hover:text-zinc-100"
            )}
          >
            Todos ({upcomingCount} próximos)
          </button>
          {(
            Object.keys(CALENDAR_EVENT_TYPE_META) as CalendarEventType[]
          ).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setTypeFilter(k)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors",
                typeFilter === k
                  ? "bg-emerald-500 text-zinc-950"
                  : "border border-zinc-200/80 text-zinc-600 hover:text-zinc-950 dark:border-white/[0.08] dark:text-zinc-400 dark:hover:text-zinc-100"
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  typeFilter === k
                    ? "bg-zinc-950"
                    : CALENDAR_EVENT_TYPE_META[k].dotClass
                )}
              />
              {CALENDAR_EVENT_TYPE_META[k].label}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <InlineAlert
          variant="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      ) : null}

      {/* Main Layout: Month Grid (left 8 cols) + Selected Day Agenda (right 4 cols) */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section className="rounded-3xl border border-zinc-200/70 bg-white p-3 sm:p-4 lg:col-span-8 dark:border-white/[0.06] dark:bg-[#111313]">
          <div className="grid grid-cols-7 gap-1 pb-2 text-center text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
            {WEEKDAYS_ES.map((day) => (
              <div key={day}>{day}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {monthCells.map((cell) => {
              const cellEvents = eventsByDate.get(cell.isoDate) ?? [];
              const isSelected = cell.isoDate === selectedIsoDate;

              return (
                <button
                  key={cell.isoDate}
                  type="button"
                  onClick={() => setSelectedIsoDate(cell.isoDate)}
                  className={cn(
                    "flex min-h-[60px] flex-col items-stretch rounded-2xl border p-1.5 text-left transition-all sm:min-h-[96px] sm:p-2",
                    isSelected
                      ? "border-emerald-500 bg-emerald-500/[0.08] ring-1 ring-emerald-500/30 dark:border-emerald-400 dark:bg-emerald-400/[0.09]"
                      : cell.inCurrentMonth
                        ? "border-zinc-200/70 bg-[#F7F9F8]/60 hover:border-zinc-300 hover:bg-white dark:border-white/[0.06] dark:bg-[#090A0A]/60 dark:hover:border-white/[0.12] dark:hover:bg-[#151818]"
                        : "border-transparent bg-transparent opacity-45 hover:opacity-75"
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={cn(
                        "flex h-6 w-6 items-center justify-center rounded-full font-mono text-xs font-semibold",
                        cell.isToday
                          ? "bg-emerald-500 text-zinc-950"
                          : "text-zinc-800 dark:text-zinc-200"
                      )}
                    >
                      {cell.dayNumber}
                    </span>
                    {cellEvents.length > 0 ? (
                      <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                        {cellEvents.length}
                      </span>
                    ) : null}
                  </div>

                  {/* Mobile compact dots (<sm) to avoid cramped truncation */}
                  {cellEvents.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap gap-1 sm:hidden">
                      {cellEvents.slice(0, 4).map((ev) => (
                        <span
                          key={ev.id}
                          className={cn(
                            "h-1.5 w-1.5 rounded-full",
                            ev.status === "canceled"
                              ? "bg-zinc-400"
                              : CALENDAR_EVENT_TYPE_META[ev.eventType].dotClass
                          )}
                        />
                      ))}
                    </div>
                  ) : null}

                  <div className="mt-1.5 hidden space-y-1 overflow-hidden sm:block">
                    {cellEvents.slice(0, 2).map((ev) => {
                      const meta = CALENDAR_EVENT_TYPE_META[ev.eventType];
                      return (
                        <div
                          key={ev.id}
                          className={cn(
                            "truncate rounded-md px-1.5 py-0.5 text-[10px] font-medium",
                            ev.status === "canceled"
                              ? "bg-zinc-200/60 text-zinc-400 line-through dark:bg-white/[0.04] dark:text-zinc-500"
                              : meta.badgeClass
                          )}
                        >
                          <span className="hidden font-mono sm:inline">
                            {extractTimeInTimezone(
                              ev.startAt,
                              data.organizationTimezone
                            )}{" "}
                          </span>
                          {ev.title}
                        </div>
                      );
                    })}
                    {cellEvents.length > 2 ? (
                      <div className="px-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                        +{cellEvents.length - 2} más
                      </div>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Right contextual panel: Day Detail */}
        <aside className="flex flex-col rounded-3xl border border-zinc-200/70 bg-white p-5 lg:col-span-4 dark:border-white/[0.06] dark:bg-[#111313]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
                Agenda del día
              </p>
              <h3 className="mt-0.5 font-mono text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                {selectedIsoDate}
              </h3>
            </div>
            {data.canWrite ? (
              <button
                type="button"
                onClick={() => {
                  setEditingEvent(null);
                  setModalOpen(true);
                }}
                className="inline-flex h-8 items-center gap-1 rounded-full bg-emerald-500/15 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/25 dark:bg-emerald-400/15 dark:text-emerald-300"
              >
                <Plus className="h-3.5 w-3.5" />
                Agregar
              </button>
            ) : null}
          </div>

          <div className="mt-4 flex-1 space-y-3">
            {selectedDayEvents.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-300/80 bg-[#F7F9F8]/60 px-4 py-10 text-center dark:border-white/[0.08] dark:bg-[#090A0A]/50">
                <CalendarIcon className="mx-auto h-6 w-6 text-zinc-400" />
                <p className="mt-2 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Sin eventos para este día
                </p>
                <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                  Selecciona otro día en el mes o agenda una visita nueva.
                </p>
              </div>
            ) : (
              selectedDayEvents.map((ev) => {
                const meta = CALENDAR_EVENT_TYPE_META[ev.eventType];
                const isCanceled = ev.status === "canceled";

                return (
                  <article
                    key={ev.id}
                    className={cn(
                      "rounded-2xl border p-3.5 transition-colors",
                      isCanceled
                        ? "border-zinc-200/60 bg-zinc-100/50 opacity-65 dark:border-white/[0.05] dark:bg-white/[0.02]"
                        : "border-zinc-200/80 bg-[#F7F9F8]/70 dark:border-white/[0.07] dark:bg-[#090A0A]/70"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                            meta.badgeClass
                          )}
                        >
                          {meta.label}
                        </span>
                        <span className="rounded-full border border-zinc-200/80 bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-600 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-300">
                          {CALENDAR_STATUS_LABELS[ev.status]}
                        </span>
                      </div>

                      {data.canWrite ? (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingEvent(ev);
                            setModalOpen(true);
                          }}
                          aria-label="Editar evento"
                          className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-800 dark:hover:bg-white/[0.08] dark:hover:text-zinc-100"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>

                    <h4 className="mt-2 break-words text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                      {ev.title}
                    </h4>

                    <div className="mt-1.5 flex items-center gap-1.5 font-mono text-xs text-zinc-600 dark:text-zinc-300">
                      <Clock className="h-3.5 w-3.5 text-emerald-500" />
                      <span>
                        {extractTimeInTimezone(
                          ev.startAt,
                          data.organizationTimezone
                        )}{" "}
                        –{" "}
                        {extractTimeInTimezone(
                          ev.endAt,
                          data.organizationTimezone
                        )}
                      </span>
                    </div>

                    {ev.description ? (
                      <p className="mt-2 break-words text-xs text-zinc-600 dark:text-zinc-400">
                        {ev.description}
                      </p>
                    ) : null}

                    <div className="mt-2.5 space-y-1 text-[11px] text-zinc-600 dark:text-zinc-400">
                      {ev.propertyTitle ? (
                        <div className="flex items-center gap-1.5">
                          <Building2 className="h-3 w-3 text-emerald-500" />
                          <span className="truncate">{ev.propertyTitle}</span>
                        </div>
                      ) : null}
                      {ev.contactName ? (
                        <div className="flex items-center gap-1.5">
                          <User className="h-3 w-3 text-zinc-400" />
                          <span className="truncate">
                            {ev.contactName}
                            {ev.contactPhone ? ` · ${ev.contactPhone}` : ""}
                          </span>
                        </div>
                      ) : null}
                      {ev.assignedAgentName ? (
                        <div className="text-[10px] text-zinc-500">
                          Responsable: {ev.assignedAgentName}
                        </div>
                      ) : null}
                    </div>

                    {/* 24h Reminder badge */}
                    {ev.reminder24hEnabled ? (
                      <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/20 bg-emerald-500/[0.07] px-2.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:border-emerald-400/20 dark:text-emerald-300">
                        <Bell className="h-3 w-3" />
                        {ev.reminder24hSentAt
                          ? `Aviso 24h enviado (${formatDateTimeInTimezone(
                              ev.reminder24hSentAt,
                              data.organizationTimezone
                            )})`
                          : "Aviso 24h programado"}
                      </div>
                    ) : null}

                    {/* Quick status actions */}
                    {data.canWrite && !isCanceled && ev.status !== "completed" ? (
                      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-zinc-200/70 pt-2.5 dark:border-white/[0.06]">
                        {ev.status === "scheduled" ? (
                          <button
                            type="button"
                            disabled={isMutating}
                            onClick={() =>
                              handleStatusChange(ev.id, "confirmed")
                            }
                            className="inline-flex h-7 items-center gap-1 rounded-full bg-emerald-500 px-2.5 text-[10px] font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            Confirmar lead
                          </button>
                        ) : null}

                        <button
                          type="button"
                          disabled={isMutating}
                          onClick={() => handleStatusChange(ev.id, "completed")}
                          className="inline-flex h-7 items-center gap-1 rounded-full border border-zinc-200/80 bg-white px-2.5 text-[10px] font-medium text-zinc-700 hover:border-emerald-500/40 disabled:opacity-50 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-200"
                        >
                          Completar
                        </button>

                        <button
                          type="button"
                          disabled={isMutating}
                          onClick={() => handleStatusChange(ev.id, "canceled")}
                          className="ml-auto inline-flex h-7 items-center gap-1 rounded-full border border-red-500/20 px-2.5 text-[10px] font-medium text-red-600 hover:bg-red-500/10 disabled:opacity-50 dark:text-red-400"
                        >
                          <XCircle className="h-3 w-3" />
                          Cancelar
                        </button>
                      </div>
                    ) : null}
                  </article>
                );
              })
            )}
          </div>
        </aside>
      </div>

      {modalOpen ? (
        <CalendarEventModal
          key={editingEvent?.id ?? `new-${selectedIsoDate}-${initialDealId ?? ""}`}
          event={editingEvent}
          defaultDateIso={selectedIsoDate}
          organizationTimezone={data.organizationTimezone}
          initialDealId={initialDealId}
          initialContactId={initialContactId}
          initialPropertyId={initialPropertyId}
          currentUserId={data.currentUserId}
          properties={data.properties}
          contacts={data.contacts}
          deals={data.deals}
          agents={data.agents}
          onClose={() => {
            setModalOpen(false);
            setEditingEvent(null);
            void loadMonthEvents(viewYear, viewMonth);
          }}
        />
      ) : null}
    </div>
  );
}
