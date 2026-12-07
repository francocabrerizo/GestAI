"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  Plus,
  Sparkles,
} from "lucide-react";
import type { CalendarEventType } from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { openGestAiCopilot } from "@/shared/lib/copilot-events";
import {
  extractIsoDateInTimezone,
  extractTimeInTimezone,
  shiftIsoDateDays,
} from "@/shared/lib/dates";
import { InlineAlert, Modal, PageHeader, SurfaceCard } from "@/shared/ui";
import {
  getCalendarMonthEventsAction,
  getCalendarRangeEventsAction,
} from "../actions";
import {
  buildMonthGrid,
  buildWeekDays,
  CALENDAR_EVENT_TYPE_META,
  CALENDAR_STATUS_LABELS,
  formatDayHeadingEs,
  formatMonthHeadingEs,
  formatWeekRangeHeadingEs,
  parseTimeToMinutes,
  shiftCalendarHour,
  type CalendarEventViewItem,
  type CalendarWorkspaceData,
} from "../domain";
import { CalendarEventDetailModal } from "./CalendarEventDetailModal";
import { CalendarEventModal } from "./CalendarEventModal";

interface CalendarClientViewProps {
  data: CalendarWorkspaceData;
  canUseAi: boolean;
  initialDealId?: string;
  initialContactId?: string;
  initialPropertyId?: string;
}

type CalendarViewMode = "month" | "week";

const WEEKDAYS_ES = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const GRID_START_HOUR = 8;
const GRID_END_HOUR = 20;
const HOUR_HEIGHT_PX = 56;
const HOURS_RANGE = Array.from(
  { length: GRID_END_HOUR - GRID_START_HOUR },
  (_, idx) => GRID_START_HOUR + idx
);

interface PositionedWeekEvent {
  event: CalendarEventViewItem;
  topPx: number;
  heightPx: number;
  lane: number;
  laneCount: number;
}

function layoutDayEventsInGrid(
  dayEvents: readonly CalendarEventViewItem[],
  timezone: string
): {
  inGrid: PositionedWeekEvent[];
  offHours: CalendarEventViewItem[];
} {
  const minGrid = GRID_START_HOUR * 60;
  const maxGrid = GRID_END_HOUR * 60;
  const offHours: CalendarEventViewItem[] = [];

  const parsed: Array<{
    event: CalendarEventViewItem;
    startMin: number;
    endMin: number;
  }> = [];

  for (const ev of dayEvents) {
    const startMin = parseTimeToMinutes(
      extractTimeInTimezone(ev.startAt, timezone)
    );
    const rawEndMin = parseTimeToMinutes(
      extractTimeInTimezone(ev.endAt, timezone)
    );
    const endMin = Math.max(startMin + 30, rawEndMin);

    if (endMin <= minGrid || startMin >= maxGrid) {
      offHours.push(ev);
      continue;
    }

    parsed.push({
      event: ev,
      startMin: Math.max(minGrid, startMin),
      endMin: Math.min(maxGrid, endMin),
    });
  }

  parsed.sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);

  // Agrupación en columnas (lanes) solo para eventos que se superponen
  const positioned: PositionedWeekEvent[] = [];
  let cluster: typeof parsed = [];
  let clusterMaxEnd = -1;

  const flushCluster = () => {
    if (cluster.length === 0) return;
    const laneEnds: number[] = [];
    const assignments: Array<{ item: (typeof parsed)[number]; lane: number }> =
      [];

    for (const item of cluster) {
      let assignedLane = laneEnds.findIndex((end) => end <= item.startMin);
      if (assignedLane === -1) {
        assignedLane = laneEnds.length;
        laneEnds.push(item.endMin);
      } else {
        laneEnds[assignedLane] = item.endMin;
      }
      assignments.push({ item, lane: assignedLane });
    }

    const totalLanes = Math.max(1, laneEnds.length);
    for (const { item, lane } of assignments) {
      const topPx = ((item.startMin - minGrid) / 60) * HOUR_HEIGHT_PX;
      const heightPx = Math.max(
        26,
        ((item.endMin - item.startMin) / 60) * HOUR_HEIGHT_PX
      );
      positioned.push({
        event: item.event,
        topPx,
        heightPx,
        lane,
        laneCount: totalLanes,
      });
    }
    cluster = [];
    clusterMaxEnd = -1;
  };

  for (const item of parsed) {
    if (cluster.length === 0 || item.startMin < clusterMaxEnd) {
      cluster.push(item);
      clusterMaxEnd = Math.max(clusterMaxEnd, item.endMin);
    } else {
      flushCluster();
      cluster.push(item);
      clusterMaxEnd = item.endMin;
    }
  }
  flushCluster();

  return { inGrid: positioned, offHours };
}

export function CalendarClientView({
  data,
  canUseAi,
  initialDealId,
  initialContactId,
  initialPropertyId,
}: CalendarClientViewProps) {
  const router = useRouter();
  const [todayYear, todayMonth] = data.todayIso.split("-").map(Number);
  const initialYear = todayYear || 2026;
  const initialMonth = (todayMonth || 1) - 1;

  const [viewMode, setViewMode] = useState<CalendarViewMode>("month");
  const [viewYear, setViewYear] = useState(initialYear);
  const [viewMonth, setViewMonth] = useState(initialMonth);
  const [selectedIsoDate, setSelectedIsoDate] = useState(data.todayIso);
  const [typeFilter, setTypeFilter] = useState<CalendarEventType | "all">(
    "all"
  );

  const [loadedState, setLoadedState] = useState<{
    key: string;
    baseEventsRef: CalendarEventViewItem[];
    events: CalendarEventViewItem[];
  } | null>(null);
  const [isLoadingRange, setIsLoadingRange] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [createModalState, setCreateModalState] = useState<{
    open: boolean;
    dateIso: string;
    startTime?: string;
    endTime?: string;
    editingEvent: CalendarEventViewItem | null;
  }>({
    open:
      data.canWrite &&
      Boolean(initialDealId || initialContactId || initialPropertyId),
    dateIso: data.todayIso,
    editingEvent: null,
  });

  const [detailEventId, setDetailEventId] = useState<string | null>(null);
  const [overflowDayIso, setOverflowDayIso] = useState<string | null>(null);
  const loadSeqRef = useRef(0);

  const weekDays = useMemo(
    () => buildWeekDays(selectedIsoDate, data.todayIso),
    [selectedIsoDate, data.todayIso]
  );

  const activeRangeKey =
    viewMode === "month"
      ? `month:${viewYear}-${viewMonth}`
      : `week:${weekDays[0]?.isoDate ?? selectedIsoDate}..${weekDays[6]?.isoDate ?? selectedIsoDate}`;

  const loadMonthEvents = useCallback(
    async (year: number, monthIndex: number) => {
      const seq = ++loadSeqRef.current;
      const key = `month:${year}-${monthIndex}`;
      setIsLoadingRange(true);
      setError(null);
      try {
        const res = await getCalendarMonthEventsAction({ year, monthIndex });
        if (seq !== loadSeqRef.current) return;
        if (!res.ok || !res.data) {
          setError(res.error ?? "No se pudieron cargar los eventos del mes.");
          return;
        }
        setLoadedState({
          key,
          baseEventsRef: data.events,
          events: res.data,
        });
      } catch {
        if (seq === loadSeqRef.current) {
          setError("No se pudieron cargar los eventos del mes.");
        }
      } finally {
        if (seq === loadSeqRef.current) {
          setIsLoadingRange(false);
        }
      }
    },
    [data.events]
  );

  const loadWeekEvents = useCallback(
    async (anchorIsoDate: string) => {
      const days = buildWeekDays(anchorIsoDate, data.todayIso);
      const startIsoDate = days[0]?.isoDate ?? anchorIsoDate;
      const endIsoDate = days[6]?.isoDate ?? anchorIsoDate;
      const key = `week:${startIsoDate}..${endIsoDate}`;
      const seq = ++loadSeqRef.current;
      setIsLoadingRange(true);
      setError(null);
      try {
        const res = await getCalendarRangeEventsAction({
          startIsoDate,
          endIsoDate,
        });
        if (seq !== loadSeqRef.current) return;
        if (!res.ok || !res.data) {
          setError(
            res.error ?? "No se pudieron cargar los eventos de la semana."
          );
          return;
        }
        setLoadedState({
          key,
          baseEventsRef: data.events,
          events: res.data,
        });
      } catch {
        if (seq === loadSeqRef.current) {
          setError("No se pudieron cargar los eventos de la semana.");
        }
      } finally {
        if (seq === loadSeqRef.current) {
          setIsLoadingRange(false);
        }
      }
    },
    [data.events, data.todayIso]
  );

  const reloadCurrentView = useCallback(() => {
    if (viewMode === "week") {
      void loadWeekEvents(selectedIsoDate);
    } else {
      void loadMonthEvents(viewYear, viewMonth);
    }
  }, [loadMonthEvents, loadWeekEvents, selectedIsoDate, viewMode, viewMonth, viewYear]);

  const isInitialMonthDefault =
    viewMode === "month" &&
    viewYear === initialYear &&
    viewMonth === initialMonth;

  const visibleRawEvents = useMemo(() => {
    if (
      loadedState &&
      loadedState.key === activeRangeKey &&
      (!isInitialMonthDefault || loadedState.baseEventsRef === data.events)
    ) {
      return loadedState.events;
    }
    if (isInitialMonthDefault) {
      return data.events;
    }
    return loadedState?.events ?? data.events;
  }, [activeRangeKey, data.events, isInitialMonthDefault, loadedState]);

  const filteredEvents = useMemo(() => {
    return visibleRawEvents.filter((ev) => {
      if (typeFilter !== "all" && ev.eventType !== typeFilter) return false;
      return true;
    });
  }, [visibleRawEvents, typeFilter]);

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
    for (const [, list] of map) {
      list.sort(
        (a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime()
      );
    }
    return map;
  }, [filteredEvents, data.organizationTimezone]);

  const monthCells = useMemo(
    () => buildMonthGrid(viewYear, viewMonth, data.todayIso),
    [viewYear, viewMonth, data.todayIso]
  );

  const detailEvent = useMemo(
    () => visibleRawEvents.find((ev) => ev.id === detailEventId) ?? null,
    [detailEventId, visibleRawEvents]
  );

  const selectedDayEvents = useMemo(
    () => eventsByDate.get(selectedIsoDate) ?? [],
    [eventsByDate, selectedIsoDate]
  );

  const overflowDayEvents = useMemo(
    () => (overflowDayIso ? eventsByDate.get(overflowDayIso) ?? [] : []),
    [eventsByDate, overflowDayIso]
  );

  function switchViewMode(nextMode: CalendarViewMode) {
    if (nextMode === viewMode) return;
    setViewMode(nextMode);
    if (nextMode === "week") {
      // Aseguramos rango completo servidor (incluso cuando la semana cruza 2 meses)
      void loadWeekEvents(selectedIsoDate);
    } else {
      const [y, m] = selectedIsoDate.split("-").map(Number);
      const nextYear = y || viewYear;
      const nextMonth = m ? m - 1 : viewMonth;
      setViewYear(nextYear);
      setViewMonth(nextMonth);
      void loadMonthEvents(nextYear, nextMonth);
    }
  }

  function goPrev() {
    if (viewMode === "week") {
      const nextAnchor = shiftIsoDateDays(selectedIsoDate, -7);
      setSelectedIsoDate(nextAnchor);
      const [y, m] = nextAnchor.split("-").map(Number);
      if (y && m) {
        setViewYear(y);
        setViewMonth(m - 1);
      }
      void loadWeekEvents(nextAnchor);
      return;
    }

    const nextYear = viewMonth === 0 ? viewYear - 1 : viewYear;
    const nextMonth = viewMonth === 0 ? 11 : viewMonth - 1;
    setViewYear(nextYear);
    setViewMonth(nextMonth);
    void loadMonthEvents(nextYear, nextMonth);
  }

  function goNext() {
    if (viewMode === "week") {
      const nextAnchor = shiftIsoDateDays(selectedIsoDate, 7);
      setSelectedIsoDate(nextAnchor);
      const [y, m] = nextAnchor.split("-").map(Number);
      if (y && m) {
        setViewYear(y);
        setViewMonth(m - 1);
      }
      void loadWeekEvents(nextAnchor);
      return;
    }

    const nextYear = viewMonth === 11 ? viewYear + 1 : viewYear;
    const nextMonth = viewMonth === 11 ? 0 : viewMonth + 1;
    setViewYear(nextYear);
    setViewMonth(nextMonth);
    void loadMonthEvents(nextYear, nextMonth);
  }

  function goToday() {
    setSelectedIsoDate(data.todayIso);
    const [y, m] = data.todayIso.split("-").map(Number);
    if (y && m) {
      setViewYear(y);
      setViewMonth(m - 1);
    }
    if (viewMode === "week") {
      void loadWeekEvents(data.todayIso);
    } else if (y && m) {
      void loadMonthEvents(y, m - 1);
    }
  }

  function openCreateModal(dateIso: string, startTime?: string) {
    if (!data.canWrite) return;
    setCreateModalState({
      open: true,
      dateIso,
      startTime,
      endTime: startTime ? shiftCalendarHour(startTime, 1) : undefined,
      editingEvent: null,
    });
  }

  function openEditModal(ev: CalendarEventViewItem) {
    setDetailEventId(null);
    setOverflowDayIso(null);
    setCreateModalState({
      open: true,
      dateIso: extractIsoDateInTimezone(ev.startAt, data.organizationTimezone),
      editingEvent: ev,
    });
  }

  const periodHeading =
    viewMode === "month"
      ? formatMonthHeadingEs(viewYear, viewMonth)
      : formatWeekRangeHeadingEs(weekDays);

  return (
    <div className="space-y-4 pb-24 lg:pb-6">
      <PageHeader
        title="Calendario"
        subtitle="Agenda operativa estilo Google Calendar con visitas, vencimientos, reuniones y avisos automáticos."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canUseAi ? (
              <button
                type="button"
                onClick={() =>
                  openGestAiCopilot(
                    `Revisa mi agenda para el ${selectedIsoDate} y propón una nueva visita o recordatorio sin superposiciones.`
                  )
                }
                className="inline-flex h-10 items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Gestionar agenda con Gest AI
              </button>
            ) : null}

            {data.canWrite ? (
              <button
                type="button"
                onClick={() => openCreateModal(selectedIsoDate)}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
              >
                <Plus className="h-4 w-4" />
                Agendar evento
              </button>
            ) : null}
          </div>
        }
      />

      {/* Toolbar compacta estilo Google Calendar */}
      <SurfaceCard className="space-y-3 p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Navegación temporal */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={goToday}
              className="h-9 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-emerald-500/40 hover:bg-emerald-500/[0.08]"
            >
              Hoy
            </button>

            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={goPrev}
                aria-label={
                  viewMode === "month" ? "Mes anterior" : "Semana anterior"
                }
                className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-subtle)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={goNext}
                aria-label={
                  viewMode === "month" ? "Mes siguiente" : "Semana siguiente"
                }
                className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-subtle)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <h2 className="inline-flex items-center gap-2 px-1 text-sm font-semibold tracking-tight text-[var(--text-primary)] sm:text-base">
              <span>{periodHeading}</span>
              {isLoadingRange ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-500" />
              ) : null}
            </h2>
          </div>

          {/* Toggle Mes / Semana */}
          <div
            role="tablist"
            aria-label="Modo de vista del calendario"
            className="inline-flex rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "month"}
              onClick={() => switchViewMode("month")}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
                viewMode === "month"
                  ? "bg-emerald-500 text-zinc-950"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              Mes
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "week"}
              onClick={() => switchViewMode("week")}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
                viewMode === "week"
                  ? "bg-emerald-500 text-zinc-950"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              Semana
            </button>
          </div>
        </div>

        {/* Filtros por tipo sobrios */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-3">
          <button
            type="button"
            onClick={() => setTypeFilter("all")}
            className={cn(
              "rounded-full px-3 py-1 text-xs font-medium transition-colors",
              typeFilter === "all"
                ? "bg-emerald-500 text-zinc-950"
                : "border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            )}
          >
            Todos ({visibleRawEvents.length})
          </button>
          {(
            Object.keys(CALENDAR_EVENT_TYPE_META) as CalendarEventType[]
          ).map((k) => {
            const meta = CALENDAR_EVENT_TYPE_META[k];
            const active = typeFilter === k;
            return (
              <button
                key={k}
                type="button"
                onClick={() => setTypeFilter(k)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors",
                  active
                    ? "bg-emerald-500 text-zinc-950"
                    : "border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    active ? "bg-zinc-950" : meta.dotClass
                  )}
                />
                {meta.label}
              </button>
            );
          })}
        </div>
      </SurfaceCard>

      {error ? (
        <InlineAlert
          variant="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      ) : null}

      {/* VISTA MES (Full-width Google Calendar) */}
      {viewMode === "month" ? (
        <div className="space-y-4">
          <SurfaceCard className="overflow-hidden p-0">
            <div className="grid grid-cols-7 border-b border-[var(--border-subtle)] bg-[var(--bg-inset)] text-center text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              {WEEKDAYS_ES.map((day) => (
                <div key={day} className="py-2.5">
                  {day}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 divide-x divide-y divide-[var(--border-subtle)]">
              {monthCells.map((cell) => {
                const cellEvents = eventsByDate.get(cell.isoDate) ?? [];
                const isSelected = cell.isoDate === selectedIsoDate;

                return (
                  <div
                    key={cell.isoDate}
                    onClick={() => setSelectedIsoDate(cell.isoDate)}
                    className={cn(
                      "group relative flex min-h-[68px] cursor-pointer flex-col p-1.5 transition-colors sm:min-h-[120px] sm:p-2",
                      isSelected
                        ? "bg-emerald-500/[0.06] dark:bg-emerald-400/[0.06]"
                        : cell.inCurrentMonth
                          ? "bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)]/60"
                          : "bg-[var(--bg-inset)]/60 text-[var(--text-muted)] opacity-60 hover:opacity-85"
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={cn(
                          "flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
                          cell.isToday
                            ? "bg-emerald-500 text-zinc-950"
                            : isSelected
                              ? "border border-emerald-500/50 text-emerald-700 dark:text-emerald-300"
                              : "text-[var(--text-primary)]"
                        )}
                      >
                        {cell.dayNumber}
                      </span>

                      {data.canWrite ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedIsoDate(cell.isoDate);
                            openCreateModal(cell.isoDate);
                          }}
                          aria-label={`Agendar evento el ${cell.isoDate}`}
                          className="hidden h-5 w-5 items-center justify-center rounded-full text-[var(--text-muted)] opacity-0 transition-opacity hover:bg-emerald-500/15 hover:text-emerald-600 group-hover:opacity-100 sm:inline-flex dark:hover:text-emerald-400"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>

                    {/* Puntos en móvil (<sm) */}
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
                        {cellEvents.length > 4 ? (
                          <span className="text-[9px] font-semibold tabular-nums text-[var(--text-muted)]">
                            +{cellEvents.length - 4}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    {/* Bloques legibles en tablet/desktop (sm+) */}
                    <div className="mt-1.5 hidden flex-1 space-y-1 sm:block">
                      {cellEvents.slice(0, 3).map((ev) => {
                        const meta = CALENDAR_EVENT_TYPE_META[ev.eventType];
                        const isCanceled = ev.status === "canceled";
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedIsoDate(cell.isoDate);
                              setDetailEventId(ev.id);
                            }}
                            className={cn(
                              "flex w-full items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-left text-[11px] font-medium transition-colors",
                              isCanceled
                                ? "border-l-[3px] border-zinc-400 bg-zinc-200/60 text-zinc-500 line-through dark:bg-white/[0.04]"
                                : meta.blockClass
                            )}
                          >
                            <span className="shrink-0 font-mono text-[10px] opacity-80">
                              {extractTimeInTimezone(
                                ev.startAt,
                                data.organizationTimezone
                              )}
                            </span>
                            <span className="truncate">{ev.title}</span>
                          </button>
                        );
                      })}

                      {cellEvents.length > 3 ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedIsoDate(cell.isoDate);
                            setOverflowDayIso(cell.isoDate);
                          }}
                          className="w-full rounded-md px-1.5 py-0.5 text-left text-[11px] font-semibold text-emerald-600 transition-colors hover:bg-emerald-500/10 dark:text-emerald-400"
                        >
                          +{cellEvents.length - 3} más
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </SurfaceCard>

          {/* Agenda móvil del día seleccionado (<sm) para tocar cualquier evento sin recargar la grilla */}
          <SurfaceCard className="p-4 sm:hidden">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
                  Día seleccionado
                </p>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  {formatDayHeadingEs(selectedIsoDate)}
                </h3>
              </div>
              {data.canWrite ? (
                <button
                  type="button"
                  onClick={() => openCreateModal(selectedIsoDate)}
                  className="inline-flex h-8 items-center gap-1 rounded-full bg-emerald-500/15 px-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Agendar
                </button>
              ) : null}
            </div>

            <div className="mt-3 space-y-2">
              {selectedDayEvents.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 py-6 text-center text-xs text-[var(--text-muted)]">
                  Sin eventos cargados para este día.
                </div>
              ) : (
                selectedDayEvents.map((ev) => {
                  const meta = CALENDAR_EVENT_TYPE_META[ev.eventType];
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => setDetailEventId(ev.id)}
                      className={cn(
                        "flex w-full items-start justify-between gap-3 rounded-2xl p-3 text-left transition-colors",
                        ev.status === "canceled"
                          ? "border border-[var(--border-subtle)] bg-[var(--bg-inset)] opacity-65"
                          : meta.blockClass
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold">
                          {ev.title}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] opacity-80">
                          {extractTimeInTimezone(
                            ev.startAt,
                            data.organizationTimezone
                          )}{" "}
                          –{" "}
                          {extractTimeInTimezone(
                            ev.endAt,
                            data.organizationTimezone
                          )}{" "}
                          · {meta.label}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full border border-current/20 px-2 py-0.5 text-[10px] font-medium">
                        {CALENDAR_STATUS_LABELS[ev.status]}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </SurfaceCard>
        </div>
      ) : (
        /* VISTA SEMANA */
        <>
          {/* Semana Mobile (<md): selector horizontal de 7 días + agenda vertical del día (cero scroll horizontal) */}
          <div className="space-y-3 md:hidden">
            <SurfaceCard className="p-2.5">
              <div className="grid grid-cols-7 gap-1">
                {weekDays.map((day) => {
                  const dayEvents = eventsByDate.get(day.isoDate) ?? [];
                  const isSelected = day.isoDate === selectedIsoDate;
                  return (
                    <button
                      key={day.isoDate}
                      type="button"
                      onClick={() => setSelectedIsoDate(day.isoDate)}
                      className={cn(
                        "flex flex-col items-center rounded-2xl py-2 transition-colors",
                        isSelected
                          ? "bg-emerald-500 text-zinc-950"
                          : day.isToday
                            ? "border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                      )}
                    >
                      <span className="text-[10px] font-medium uppercase opacity-80">
                        {day.weekdayShort}
                      </span>
                      <span className="mt-0.5 text-sm font-semibold tabular-nums">
                        {day.dayNumber}
                      </span>
                      <span
                        className={cn(
                          "mt-1 h-1.5 w-1.5 rounded-full",
                          dayEvents.length > 0
                            ? isSelected
                              ? "bg-zinc-950"
                              : "bg-emerald-500"
                            : "bg-transparent"
                        )}
                      />
                    </button>
                  );
                })}
              </div>
            </SurfaceCard>

            <SurfaceCard className="p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
                    Agenda semanal
                  </p>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    {formatDayHeadingEs(selectedIsoDate)}
                  </h3>
                </div>
                {data.canWrite ? (
                  <button
                    type="button"
                    onClick={() => openCreateModal(selectedIsoDate, "10:00")}
                    className="inline-flex h-8 items-center gap-1 rounded-full bg-emerald-500 px-3 text-xs font-semibold text-zinc-950"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Nuevo
                  </button>
                ) : null}
              </div>

              <div className="mt-3 space-y-2.5">
                {selectedDayEvents.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 py-8 text-center">
                    <CalendarIcon className="mx-auto h-5 w-5 text-[var(--text-muted)]" />
                    <p className="mt-2 text-xs font-medium text-[var(--text-secondary)]">
                      Sin eventos agendados este día
                    </p>
                  </div>
                ) : (
                  selectedDayEvents.map((ev) => {
                    const meta = CALENDAR_EVENT_TYPE_META[ev.eventType];
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => setDetailEventId(ev.id)}
                        className={cn(
                          "flex w-full flex-col gap-1 rounded-2xl p-3.5 text-left transition-colors",
                          ev.status === "canceled"
                            ? "border border-[var(--border-subtle)] bg-[var(--bg-inset)] opacity-65"
                            : meta.blockClass
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold">
                            <Clock className="h-3 w-3" />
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
                          <span className="rounded-full border border-current/20 px-2 py-0.5 text-[10px] font-semibold">
                            {meta.label}
                          </span>
                        </div>
                        <p className="text-sm font-semibold">{ev.title}</p>
                        {ev.propertyTitle ? (
                          <p className="truncate text-xs opacity-80">
                            {ev.propertyTitle}
                          </p>
                        ) : null}
                      </button>
                    );
                  })
                )}
              </div>
            </SurfaceCard>
          </div>

          {/* Semana Desktop (md+): grilla horaria 08:00–20:00 estilo Google Calendar */}
          <SurfaceCard className="hidden overflow-hidden p-0 md:block">
            {/* Cabecera 7 días */}
            <div className="grid grid-cols-[64px_repeat(7,minmax(0,1fr))] border-b border-[var(--border-subtle)] bg-[var(--bg-inset)]">
              <div className="flex items-center justify-center border-r border-[var(--border-subtle)] text-[10px] font-medium uppercase text-[var(--text-muted)]">
                Hora
              </div>
              {weekDays.map((day) => {
                const isSelected = day.isoDate === selectedIsoDate;
                return (
                  <button
                    key={day.isoDate}
                    type="button"
                    onClick={() => setSelectedIsoDate(day.isoDate)}
                    className={cn(
                      "flex flex-col items-center border-r border-[var(--border-subtle)] py-2.5 last:border-r-0 transition-colors hover:bg-[var(--bg-hover)]/60",
                      isSelected && "bg-emerald-500/[0.06]"
                    )}
                  >
                    <span className="text-[11px] font-medium uppercase text-[var(--text-muted)]">
                      {day.weekdayShort}
                    </span>
                    <span
                      className={cn(
                        "mt-1 flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold tabular-nums",
                        day.isToday
                          ? "bg-emerald-500 text-zinc-950"
                          : "text-[var(--text-primary)]"
                      )}
                    >
                      {day.dayNumber}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Franja superior para eventos fuera del rango 08:00–20:00 si existen */}
            {weekDays.some((day) => {
              const { offHours } = layoutDayEventsInGrid(
                eventsByDate.get(day.isoDate) ?? [],
                data.organizationTimezone
              );
              return offHours.length > 0;
            }) ? (
              <div className="grid grid-cols-[64px_repeat(7,minmax(0,1fr))] border-b border-[var(--border-subtle)] bg-[var(--bg-inset)]/50">
                <div className="flex items-center justify-center border-r border-[var(--border-subtle)] px-1 py-1.5 text-[10px] font-medium text-[var(--text-muted)]">
                  Otro horario
                </div>
                {weekDays.map((day) => {
                  const { offHours } = layoutDayEventsInGrid(
                    eventsByDate.get(day.isoDate) ?? [],
                    data.organizationTimezone
                  );
                  return (
                    <div
                      key={day.isoDate}
                      className="space-y-1 border-r border-[var(--border-subtle)] p-1 last:border-r-0"
                    >
                      {offHours.map((ev) => {
                        const meta = CALENDAR_EVENT_TYPE_META[ev.eventType];
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => setDetailEventId(ev.id)}
                            className={cn(
                              "block w-full truncate rounded px-1.5 py-0.5 text-left text-[10px] font-medium",
                              meta.blockClass
                            )}
                          >
                            {extractTimeInTimezone(
                              ev.startAt,
                              data.organizationTimezone
                            )}{" "}
                            {ev.title}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            ) : null}

            {/* Cuerpo horario 08:00–20:00 */}
            <div className="max-h-[680px] overflow-y-auto">
              <div
                className="grid grid-cols-[64px_repeat(7,minmax(0,1fr))]"
                style={{
                  height: `${HOURS_RANGE.length * HOUR_HEIGHT_PX}px`,
                }}
              >
                {/* Columna de horas */}
                <div className="border-r border-[var(--border-subtle)] bg-[var(--bg-inset)]/40">
                  {HOURS_RANGE.map((hour) => (
                    <div
                      key={hour}
                      style={{ height: `${HOUR_HEIGHT_PX}px` }}
                      className="border-b border-[var(--border-subtle)] pr-2 pt-1 text-right font-mono text-[10px] text-[var(--text-muted)]"
                    >
                      {String(hour).padStart(2, "0")}:00
                    </div>
                  ))}
                </div>

                {/* 7 columnas de días */}
                {weekDays.map((day) => {
                  const dayEvents = eventsByDate.get(day.isoDate) ?? [];
                  const { inGrid } = layoutDayEventsInGrid(
                    dayEvents,
                    data.organizationTimezone
                  );

                  return (
                    <div
                      key={day.isoDate}
                      className={cn(
                        "relative border-r border-[var(--border-subtle)] last:border-r-0",
                        day.isToday && "bg-emerald-500/[0.025]"
                      )}
                    >
                      {/* Celdas horarias clickeables para agendar */}
                      {HOURS_RANGE.map((hour) => {
                        const hhmm = `${String(hour).padStart(2, "0")}:00`;
                        return (
                          <button
                            key={hour}
                            type="button"
                            disabled={!data.canWrite}
                            onClick={() => {
                              setSelectedIsoDate(day.isoDate);
                              openCreateModal(day.isoDate, hhmm);
                            }}
                            aria-label={`Agendar el ${day.isoDate} a las ${hhmm}`}
                            style={{ height: `${HOUR_HEIGHT_PX}px` }}
                            className={cn(
                              "block w-full border-b border-[var(--border-subtle)] text-left transition-colors",
                              data.canWrite
                                ? "hover:bg-emerald-500/[0.06]"
                                : "cursor-default"
                            )}
                          />
                        );
                      })}

                      {/* Bloques posicionados de eventos */}
                      {inGrid.map(({ event, topPx, heightPx, lane, laneCount }) => {
                        const meta = CALENDAR_EVENT_TYPE_META[event.eventType];
                        const isCanceled = event.status === "canceled";
                        const widthPct = 100 / laneCount;
                        const leftPct = lane * widthPct;

                        return (
                          <button
                            key={event.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDetailEventId(event.id);
                            }}
                            style={{
                              top: `${topPx + 1}px`,
                              height: `${Math.max(24, heightPx - 2)}px`,
                              left: `calc(${leftPct}% + 2px)`,
                              width: `calc(${widthPct}% - 4px)`,
                            }}
                            className={cn(
                              "absolute z-10 overflow-hidden rounded-lg px-2 py-1 text-left shadow-xs transition-colors",
                              isCanceled
                                ? "border-l-[3px] border-zinc-400 bg-zinc-200/80 text-zinc-500 line-through dark:bg-zinc-800/80"
                                : meta.blockClass
                            )}
                          >
                            <p className="truncate text-[11px] font-semibold leading-tight">
                              {event.title}
                            </p>
                            {heightPx >= 40 ? (
                              <p className="mt-0.5 truncate font-mono text-[10px] opacity-80">
                                {extractTimeInTimezone(
                                  event.startAt,
                                  data.organizationTimezone
                                )}{" "}
                                –{" "}
                                {extractTimeInTimezone(
                                  event.endAt,
                                  data.organizationTimezone
                                )}
                              </p>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </SurfaceCard>
        </>
      )}

      {/* Modal "+N más" para días muy cargados en vista Mes */}
      {overflowDayIso ? (
        <Modal
          open
          onClose={() => setOverflowDayIso(null)}
          title={formatDayHeadingEs(overflowDayIso)}
          subtitle={`${overflowDayEvents.length} eventos agendados`}
          maxWidth="md"
        >
          <div className="space-y-2">
            {overflowDayEvents.map((ev) => {
              const meta = CALENDAR_EVENT_TYPE_META[ev.eventType];
              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => {
                    setOverflowDayIso(null);
                    setDetailEventId(ev.id);
                  }}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 rounded-2xl p-3 text-left transition-colors",
                    ev.status === "canceled"
                      ? "border border-[var(--border-subtle)] bg-[var(--bg-inset)] opacity-65"
                      : meta.blockClass
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold">{ev.title}</p>
                    <p className="mt-0.5 font-mono text-[11px] opacity-80">
                      {extractTimeInTimezone(
                        ev.startAt,
                        data.organizationTimezone
                      )}{" "}
                      –{" "}
                      {extractTimeInTimezone(
                        ev.endAt,
                        data.organizationTimezone
                      )}{" "}
                      · {meta.label}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full border border-current/20 px-2 py-0.5 text-[10px] font-medium">
                    {CALENDAR_STATUS_LABELS[ev.status]}
                  </span>
                </button>
              );
            })}
          </div>
        </Modal>
      ) : null}

      {/* Modal de detalle con acciones contextuales por tipo */}
      {detailEvent ? (
        <CalendarEventDetailModal
          event={detailEvent}
          organizationTimezone={data.organizationTimezone}
          canWrite={data.canWrite}
          onClose={() => setDetailEventId(null)}
          onEdit={openEditModal}
          onMutated={() => {
            router.refresh();
            reloadCurrentView();
          }}
        />
      ) : null}

      {/* Modal de creación / edición / reprogramación */}
      {createModalState.open ? (
        <CalendarEventModal
          key={
            createModalState.editingEvent?.id ??
            `new-${createModalState.dateIso}-${createModalState.startTime ?? "10:00"}-${initialDealId ?? ""}`
          }
          event={createModalState.editingEvent}
          defaultDateIso={createModalState.dateIso}
          defaultStartTime={createModalState.startTime}
          defaultEndTime={createModalState.endTime}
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
            setCreateModalState({
              open: false,
              dateIso: selectedIsoDate,
              editingEvent: null,
            });
            reloadCurrentView();
          }}
        />
      ) : null}
    </div>
  );
}
