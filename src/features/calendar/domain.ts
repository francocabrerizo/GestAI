import type {
  CalendarEventStatus,
  CalendarEventType,
} from "@/shared/db/types";

export interface CalendarEventTypeMeta {
  key: CalendarEventType;
  label: string;
  badgeClass: string;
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
    dotClass: "bg-emerald-500 dark:bg-emerald-400",
  },
  deadline: {
    key: "deadline",
    label: "Vencimiento",
    badgeClass:
      "border-amber-500/25 bg-amber-500/12 text-amber-700 dark:border-amber-400/25 dark:bg-amber-400/12 dark:text-amber-300",
    dotClass: "bg-amber-500 dark:bg-amber-400",
  },
  meeting: {
    key: "meeting",
    label: "Reunión",
    badgeClass:
      "border-sky-500/25 bg-sky-500/12 text-sky-700 dark:border-sky-400/25 dark:bg-sky-400/12 dark:text-sky-300",
    dotClass: "bg-sky-500 dark:bg-sky-400",
  },
  maintenance: {
    key: "maintenance",
    label: "Mantenimiento",
    badgeClass:
      "border-violet-500/25 bg-violet-500/12 text-violet-700 dark:border-violet-400/25 dark:bg-violet-400/12 dark:text-violet-300",
    dotClass: "bg-violet-500 dark:bg-violet-400",
  },
  other: {
    key: "other",
    label: "Otro",
    badgeClass:
      "border-zinc-300/80 bg-zinc-200/60 text-zinc-700 dark:border-white/[0.1] dark:bg-white/[0.07] dark:text-zinc-300",
    dotClass: "bg-zinc-500 dark:bg-zinc-400",
  },
};

export const CALENDAR_STATUS_LABELS: Record<CalendarEventStatus, string> = {
  scheduled: "Agendado",
  confirmed: "Confirmado",
  completed: "Completado",
  canceled: "Cancelado",
};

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
  canWrite: boolean;
}

export interface MonthDayCell {
  isoDate: string;
  dayNumber: number;
  inCurrentMonth: boolean;
  isToday: boolean;
}

export function toLocalIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function extractLocalTimeHHMM(isoString: string): string {
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return "10:00";
  const h = String(dt.getHours()).padStart(2, "0");
  const m = String(dt.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}

export function buildMonthGrid(year: number, monthIndex: number): MonthDayCell[] {
  const firstOfMonth = new Date(year, monthIndex, 1);
  // Monday-first grid (0 = Monday ... 6 = Sunday)
  const startWeekday = (firstOfMonth.getDay() + 6) % 7;
  const gridStart = new Date(year, monthIndex, 1 - startWeekday);
  const todayIso = toLocalIsoDate(new Date());

  const cells: MonthDayCell[] = [];
  for (let i = 0; i < 42; i++) {
    const cellDate = new Date(
      gridStart.getFullYear(),
      gridStart.getMonth(),
      gridStart.getDate() + i
    );
    const isoDate = toLocalIsoDate(cellDate);
    cells.push({
      isoDate,
      dayNumber: cellDate.getDate(),
      inCurrentMonth: cellDate.getMonth() === monthIndex,
      isToday: isoDate === todayIso,
    });
  }
  return cells;
}

export function formatMonthHeadingEs(year: number, monthIndex: number): string {
  const dt = new Date(year, monthIndex, 1);
  const formatted = new Intl.DateTimeFormat("es-AR", {
    month: "long",
    year: "numeric",
  }).format(dt);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}
