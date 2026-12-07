import type {
  CalendarEventStatus,
  CalendarEventType,
} from "@/shared/db/types";

export interface CalendarEventTypeMeta {
  key: CalendarEventType;
  label: string;
  badgeClass: string;
  blockClass: string;
  dotClass: string;
}

export const CALENDAR_EVENT_TYPE_META: Record<
  CalendarEventType,
  CalendarEventTypeMeta
> = {
  showing: {
    key: "showing",
    label: "Visita",
    badgeClass:
      "border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/12 dark:text-emerald-300",
    blockClass:
      "border-l-[3px] border-emerald-500 bg-emerald-500/12 text-emerald-900 hover:bg-emerald-500/18 dark:border-emerald-400 dark:bg-emerald-500/15 dark:text-emerald-100 dark:hover:bg-emerald-500/22",
    dotClass: "bg-emerald-500 dark:bg-emerald-400",
  },
  deadline: {
    key: "deadline",
    label: "Vencimiento",
    badgeClass:
      "border-amber-500/25 bg-amber-500/12 text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/12 dark:text-amber-300",
    blockClass:
      "border-l-[3px] border-amber-500 bg-amber-500/12 text-amber-950 hover:bg-amber-500/18 dark:border-amber-400 dark:bg-amber-500/15 dark:text-amber-100 dark:hover:bg-amber-500/22",
    dotClass: "bg-amber-500 dark:bg-amber-400",
  },
  meeting: {
    key: "meeting",
    label: "Reunión",
    badgeClass:
      "border-sky-500/25 bg-sky-500/12 text-sky-800 dark:border-sky-400/25 dark:bg-sky-400/12 dark:text-sky-300",
    blockClass:
      "border-l-[3px] border-sky-500 bg-sky-500/12 text-sky-950 hover:bg-sky-500/18 dark:border-sky-400 dark:bg-sky-500/15 dark:text-sky-100 dark:hover:bg-sky-500/22",
    dotClass: "bg-sky-500 dark:bg-sky-400",
  },
  maintenance: {
    key: "maintenance",
    label: "Mantenimiento",
    badgeClass:
      "border-violet-500/25 bg-violet-500/12 text-violet-800 dark:border-violet-400/25 dark:bg-violet-400/12 dark:text-violet-300",
    blockClass:
      "border-l-[3px] border-violet-500 bg-violet-500/12 text-violet-950 hover:bg-violet-500/18 dark:border-violet-400 dark:bg-violet-500/15 dark:text-violet-100 dark:hover:bg-violet-500/22",
    dotClass: "bg-violet-500 dark:bg-violet-400",
  },
  other: {
    key: "other",
    label: "Otro",
    badgeClass:
      "border-zinc-300/80 bg-zinc-200/60 text-zinc-700 dark:border-white/[0.1] dark:bg-white/[0.07] dark:text-zinc-300",
    blockClass:
      "border-l-[3px] border-zinc-400 bg-zinc-200/70 text-zinc-900 hover:bg-zinc-200 dark:border-zinc-500 dark:bg-white/[0.08] dark:text-zinc-100 dark:hover:bg-white/[0.12]",
    dotClass: "bg-zinc-500 dark:bg-zinc-400",
  },
};

export const CALENDAR_STATUS_LABELS: Record<CalendarEventStatus, string> = {
  scheduled: "Agendado",
  confirmed: "Confirmado",
  completed: "Completado",
  canceled: "Suspendido",
};

export const CALENDAR_STATUS_BADGE_CLASSES: Record<
  CalendarEventStatus,
  string
> = {
  scheduled:
    "border-zinc-200/80 bg-zinc-100/80 text-zinc-700 dark:border-white/[0.1] dark:bg-white/[0.06] dark:text-zinc-300",
  confirmed:
    "border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/12 dark:text-emerald-300",
  completed:
    "border-sky-500/25 bg-sky-500/12 text-sky-700 dark:border-sky-400/25 dark:bg-sky-400/12 dark:text-sky-300",
  canceled:
    "border-red-500/25 bg-red-500/10 text-red-700 dark:border-red-400/25 dark:bg-red-500/12 dark:text-red-300",
};

export type CalendarContextualActionKey =
  | "send_reminder"
  | "confirm_meeting"
  | "cancel_meeting"
  | "reschedule"
  | "open_lease"
  | "mark_handled"
  | "open_work_order"
  | "mark_resolved"
  | "complete"
  | "cancel";

export function getContextualActionsForEventType(
  eventType: CalendarEventType
): readonly CalendarContextualActionKey[] {
  switch (eventType) {
    case "showing":
    case "meeting":
      return [
        "send_reminder",
        "confirm_meeting",
        "cancel_meeting",
        "reschedule",
      ];
    case "deadline":
      return ["open_lease", "mark_handled"];
    case "maintenance":
      return ["open_work_order", "mark_resolved"];
    case "other":
    default:
      return ["complete", "cancel"];
  }
}

export function normalizeCalendarEventType(
  value: string | null | undefined
): CalendarEventType {
  if (
    value === "showing" ||
    value === "deadline" ||
    value === "meeting" ||
    value === "maintenance" ||
    value === "other"
  ) {
    return value;
  }
  return "other";
}

export function normalizeCalendarEventStatus(
  value: string | null | undefined
): CalendarEventStatus {
  if (
    value === "scheduled" ||
    value === "confirmed" ||
    value === "completed" ||
    value === "canceled"
  ) {
    return value;
  }
  return "scheduled";
}

export interface CalendarEventViewItem {
  id: string;
  title: string;
  description: string | null;
  eventType: CalendarEventType;
  status: CalendarEventStatus;
  startAt: string;
  endAt: string;
  reminder24hEnabled: boolean;
  reminder24hSentAt: string | null;
  leadConfirmedAt: string | null;
  assignedTo: string | null;
  assignedAgentName: string | null;
  propertyId: string | null;
  propertyTitle: string | null;
  contactId: string | null;
  contactName: string | null;
  contactPhone: string | null;
  dealId: string | null;
  dealTitle: string | null;
  workOrderId: string | null;
}

export interface CalendarOptionItem {
  id: string;
  label: string;
  secondary?: string | null;
  contactId?: string | null;
  propertyId?: string | null;
  assignedTo?: string | null;
}

export interface CalendarWorkspaceData {
  events: CalendarEventViewItem[];
  properties: CalendarOptionItem[];
  contacts: CalendarOptionItem[];
  deals: CalendarOptionItem[];
  agents: CalendarOptionItem[];
  currentUserId: string;
  organizationName: string;
  organizationTimezone: string;
  todayIso: string;
  canWrite: boolean;
}

export interface MonthDayCell {
  isoDate: string;
  dayNumber: number;
  inCurrentMonth: boolean;
  isToday: boolean;
}

export interface WeekDayCell extends MonthDayCell {
  weekdayShort: string;
  monthShort: string;
  year: number;
  monthIndex: number;
}

const WEEKDAY_SHORT_MON_FIRST = [
  "Lun",
  "Mar",
  "Mié",
  "Jue",
  "Vie",
  "Sáb",
  "Dom",
] as const;

const MONTH_SHORT_ES = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
] as const;

export function buildMonthGrid(
  year: number,
  monthIndex: number,
  todayIso: string
): MonthDayCell[] {
  const firstOfMonth = new Date(Date.UTC(year, monthIndex, 1, 12, 0, 0));
  // Monday-first grid (0 = Monday ... 6 = Sunday)
  const startWeekday = (firstOfMonth.getUTCDay() + 6) % 7;

  const cells: MonthDayCell[] = [];
  for (let i = 0; i < 42; i++) {
    const cellDate = new Date(
      Date.UTC(year, monthIndex, 1 - startWeekday + i, 12, 0, 0)
    );
    const y = String(cellDate.getUTCFullYear()).padStart(4, "0");
    const m = String(cellDate.getUTCMonth() + 1).padStart(2, "0");
    const d = String(cellDate.getUTCDate()).padStart(2, "0");
    const isoDate = `${y}-${m}-${d}`;
    cells.push({
      isoDate,
      dayNumber: cellDate.getUTCDate(),
      inCurrentMonth: cellDate.getUTCMonth() === monthIndex,
      isToday: isoDate === todayIso,
    });
  }
  return cells;
}

/**
 * Construye los 7 días de la semana (lunes a domingo) que contiene `anchorIsoDate`,
 * soportando con exactitud cruces de mes y de año en UTC mediodía.
 */
export function buildWeekDays(
  anchorIsoDate: string,
  todayIso: string
): WeekDayCell[] {
  const [yRaw, mRaw, dRaw] = anchorIsoDate.split("-").map(Number);
  const year = yRaw || 2026;
  const monthIndex = (mRaw || 1) - 1;
  const day = dRaw || 1;

  const anchor = new Date(Date.UTC(year, monthIndex, day, 12, 0, 0));
  const mondayOffset = (anchor.getUTCDay() + 6) % 7;

  const days: WeekDayCell[] = [];
  for (let i = 0; i < 7; i++) {
    const dt = new Date(
      Date.UTC(year, monthIndex, day - mondayOffset + i, 12, 0, 0)
    );
    const cellYear = dt.getUTCFullYear();
    const cellMonthIndex = dt.getUTCMonth();
    const cellDay = dt.getUTCDate();
    const isoDate = `${String(cellYear).padStart(4, "0")}-${String(
      cellMonthIndex + 1
    ).padStart(2, "0")}-${String(cellDay).padStart(2, "0")}`;

    days.push({
      isoDate,
      dayNumber: cellDay,
      inCurrentMonth: cellMonthIndex === monthIndex,
      isToday: isoDate === todayIso,
      weekdayShort: WEEKDAY_SHORT_MON_FIRST[i] ?? "Lun",
      monthShort: MONTH_SHORT_ES[cellMonthIndex] ?? "ene",
      year: cellYear,
      monthIndex: cellMonthIndex,
    });
  }

  return days;
}

export function formatMonthHeadingEs(year: number, monthIndex: number): string {
  const dt = new Date(Date.UTC(year, monthIndex, 15, 12, 0, 0));
  const formatted = new Intl.DateTimeFormat("es-AR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(dt);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function formatWeekRangeHeadingEs(days: readonly WeekDayCell[]): string {
  if (days.length === 0) return "";
  const first = days[0];
  const last = days[days.length - 1];

  if (first.year !== last.year) {
    return `${first.dayNumber} ${first.monthShort} ${first.year} – ${last.dayNumber} ${last.monthShort} ${last.year}`;
  }
  if (first.monthIndex !== last.monthIndex) {
    return `${first.dayNumber} ${first.monthShort} – ${last.dayNumber} ${last.monthShort} ${last.year}`;
  }
  return `${first.dayNumber} – ${last.dayNumber} ${last.monthShort} ${last.year}`;
}

export function formatDayHeadingEs(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const formatted = new Intl.DateTimeFormat("es-AR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(dt);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function parseTimeToMinutes(hhmm: string): number {
  const [hRaw, mRaw] = hhmm.split(":").map(Number);
  const h = Number.isFinite(hRaw) ? hRaw : 0;
  const m = Number.isFinite(mRaw) ? mRaw : 0;
  return h * 60 + m;
}

export function shiftCalendarHour(hhmm: string, deltaHours: number): string {
  const total = Math.min(
    23 * 60 + 59,
    Math.max(0, parseTimeToMinutes(hhmm) + deltaHours * 60)
  );
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
