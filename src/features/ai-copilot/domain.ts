import type {
  AiActionProposalRow,
  CalendarEventRow,
  CalendarEventType,
  ContactRole,
  Currency,
  Json,
  PropertyOperationType,
  TaskPriority,
} from "@/shared/db/types";
import { isValidIsoCalendarDate } from "@/shared/db/tenant-guards";
import {
  DEFAULT_TIMEZONE,
  formatDateTimeInTimezone,
  getOrgDateParts,
  getOrgTodayIsoDate,
  localDateTimeToUtcIso,
  shiftIsoDateDays,
} from "@/shared/lib/dates";
import { MAX_MONEY_AMOUNT } from "@/shared/lib/money";

const VALID_CALENDAR_EVENT_TYPES = new Set<CalendarEventType>([
  "showing",
  "deadline",
  "meeting",
  "maintenance",
  "other",
]);

const VALID_CONTACT_ROLES = new Set<ContactRole>([
  "lead",
  "tenant",
  "owner",
  "buyer",
  "provider",
  "other",
]);

export interface ConflictSummary {
  id: string;
  title: string;
  start_at: string;
  end_at: string;
}

export interface CalendarEventProposalPayload {
  kind: "create_calendar_event";
  title: string;
  description: string;
  event_type: CalendarEventType;
  start_at: string;
  end_at: string;
  reminder_24h_enabled: boolean;
  deal_id?: string | null;
  property_id?: string | null;
  contact_id?: string | null;
  context_pathname: string;
  conflicts: ConflictSummary[];
  created_event_id?: string;
}

export interface DailyScheduleProposalPayload {
  kind: "add_daily_schedule_item";
  title: string;
  scheduled_date: string;
  scheduled_time: string | null;
  source: "ai";
  context_pathname: string;
  created_item_id?: string;
}

export interface CreateTaskProposalPayload {
  kind: "create_task";
  title: string;
  description: string;
  priority: TaskPriority;
  context_pathname: string;
  created_task_id?: string;
}

export interface CreatePropertyProposalPayload {
  kind: "create_property";
  title: string;
  operation_type: PropertyOperationType;
  status: "available";
  price: number | null;
  currency: Currency;
  neighborhood: string | null;
  description: string | null;
  context_pathname: string;
  created_property_id?: string;
}

export interface CreateContactProposalPayload {
  kind: "create_contact";
  full_name: string;
  phone: string | null;
  email: string | null;
  contact_roles: ContactRole[];
  currency: Currency;
  notes: string | null;
  context_pathname: string;
  created_contact_id?: string;
}

export interface EnableHumanTakeoverProposalPayload {
  kind: "enable_human_takeover";
  conversation_id: string;
  reason: string;
  context_pathname: string;
}

export type AiProposalPayload =
  | CalendarEventProposalPayload
  | DailyScheduleProposalPayload
  | CreateTaskProposalPayload
  | CreatePropertyProposalPayload
  | CreateContactProposalPayload
  | EnableHumanTakeoverProposalPayload;

export const PROPOSAL_ACTION_LABELS: Record<string, string> = {
  create_calendar_event: "Evento de calendario",
  add_daily_schedule_item: "Cronograma diario IA",
  create_task: "Nueva tarea pendiente",
  create_property: "Alta de propiedad",
  create_contact: "Alta de contacto",
  enable_human_takeover: "Activar Human Takeover",
};

export interface ParsedProposalIntent {
  actionType: "create_calendar_event" | "add_daily_schedule_item";
  title: string;
  description: string;
  eventType: CalendarEventType;
  startAt: Date;
  endAt: Date;
  scheduledDate: string;
  scheduledTime: string | null;
}

const ROUTE_CONTEXT_LABELS: Record<string, string> = {
  "/": "Dashboard",
  "/properties": "Mis propiedades",
  "/contacts": "Contactos",
  "/team": "Mi equipo",
  "/pipeline": "Mi embudo",
  "/chat": "Chat",
  "/leases": "Alquileres",
  "/maintenance": "Mantenimiento",
  "/billing": "Facturación",
  "/calendar": "Calendario",
  "/ai": "Gest AI",
};

export function getRouteContextLabel(pathname: string): string {
  const clean = pathname.split("?")[0] || "/";
  if (ROUTE_CONTEXT_LABELS[clean]) {
    return ROUTE_CONTEXT_LABELS[clean];
  }
  const matched = Object.entries(ROUTE_CONTEXT_LABELS).find(
    ([route]) => route !== "/" && clean.startsWith(`${route}/`)
  );
  return matched ? matched[1] : "CRM Gest";
}

const WEEKDAY_MAP: Record<string, number> = {
  domingo: 0,
  lunes: 1,
  martes: 2,
  miercoles: 3,
  miércoles: 3,
  jueves: 4,
  viernes: 5,
  sabado: 6,
  sábado: 6,
};

function resolveTargetIsoDate(
  lowerPrompt: string,
  timezone: string,
  now: Date
): string {
  const parts = getOrgDateParts(timezone, now);

  if (
    lowerPrompt.includes("pasado mañana") ||
    lowerPrompt.includes("pasado manana")
  ) {
    return shiftIsoDateDays(parts.isoDate, 2);
  }

  if (lowerPrompt.includes("mañana") || lowerPrompt.includes("manana")) {
    return shiftIsoDateDays(parts.isoDate, 1);
  }

  if (lowerPrompt.includes("hoy")) {
    return parts.isoDate;
  }

  for (const [dayName, targetDow] of Object.entries(WEEKDAY_MAP)) {
    if (lowerPrompt.includes(dayName)) {
      let delta = (targetDow - parts.weekdayIndex + 7) % 7;
      if (delta === 0) delta = 7;
      return shiftIsoDateDays(parts.isoDate, delta);
    }
  }

  const explicitDate = lowerPrompt.match(/\b(\d{1,2})\/(\d{1,2})\b/);
  if (explicitDate) {
    const day = Number(explicitDate[1]);
    const month = Number(explicitDate[2]);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      let year = parts.year;
      const candidate = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const yesterday = shiftIsoDateDays(parts.isoDate, -1);
      if (candidate < yesterday) {
        year += 1;
      }
      return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  return shiftIsoDateDays(parts.isoDate, 1);
}

function resolveTime(
  lowerPrompt: string,
  fallbackHour: number
): { hour: number; minute: number; explicit: boolean } {
  const hhmm = lowerPrompt.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (hhmm) {
    return {
      hour: Number(hhmm[1]),
      minute: Number(hhmm[2]),
      explicit: true,
    };
  }

  const spoken = lowerPrompt.match(
    /\b(?:a las\s+|las\s+)?([01]?\d|2[0-3])\s*(?:hs|h|horas)\b/
  );
  if (spoken) {
    return {
      hour: Number(spoken[1]),
      minute: 0,
      explicit: true,
    };
  }

  const aLas = lowerPrompt.match(/\ba las\s+([01]?\d|2[0-3])\b/);
  if (aLas) {
    return {
      hour: Number(aLas[1]),
      minute: 0,
      explicit: true,
    };
  }

  return { hour: fallbackHour, minute: 0, explicit: false };
}

function resolveDurationMinutes(lowerPrompt: string): number {
  const minMatch = lowerPrompt.match(/\b(\d{2,3})\s*(?:min|minutos)\b/);
  if (minMatch) {
    const mins = Number(minMatch[1]);
    if (mins >= 15 && mins <= 240) return mins;
  }

  const hrMatch = lowerPrompt.match(/\b([1-4])\s*(?:h|hs|hora|horas)\b/);
  if (hrMatch && !lowerPrompt.includes(`a las ${hrMatch[1]}`)) {
    return Number(hrMatch[1]) * 60;
  }

  return 60;
}

function inferEventType(lowerPrompt: string): CalendarEventType {
  if (
    /visita|recorrida|mostrar|depto|departamento|casa|ph|propiedad|torre|lote/.test(
      lowerPrompt
    )
  ) {
    return "showing";
  }
  if (
    /vencimiento|firma|cierre|contrato|escritura|reserva|entrega/.test(
      lowerPrompt
    )
  ) {
    return "deadline";
  }
  if (
    /reunion|reunión|llamada|call|meet|propietario|inquilino|cliente/.test(
      lowerPrompt
    )
  ) {
    return "meeting";
  }
  return "other";
}

function cleanPromptTitle(prompt: string): string {
  const trimmed = prompt
    .replace(
      /^(?:por favor\s+)?(?:agendar|agenda|programar|programa|crear evento|sumar al cronograma|agregar al cronograma|anotar en cronograma)\s+/i,
      ""
    )
    .trim();

  const normalized = trimmed || prompt.trim();
  const capitalized = normalized.charAt(0).toUpperCase() + normalized.slice(1);
  return capitalized.length > 96
    ? `${capitalized.slice(0, 93)}...`
    : capitalized;
}

export function parseSchedulingPrompt(
  prompt: string,
  pathname: string,
  timezone: string = DEFAULT_TIMEZONE,
  now: Date = new Date()
): ParsedProposalIntent {
  const lower = prompt.toLowerCase();
  const isDailyScheduleIntent =
    /cronograma|lista de hoy|tarea ia|sumar hoy|agregar hoy/.test(lower);

  const eventType = inferEventType(lower);
  const title = cleanPromptTitle(prompt);
  const nowParts = getOrgDateParts(timezone, now);

  if (isDailyScheduleIntent) {
    const time = resolveTime(
      lower,
      Math.min(Math.max(nowParts.hour + 1, 9), 19)
    );
    const scheduledTime = `${String(time.hour).padStart(2, "0")}:${String(
      time.minute
    ).padStart(2, "0")}:00`;

    return {
      actionType: "add_daily_schedule_item",
      title,
      description: `Sugerido por Gest AI desde ${getRouteContextLabel(pathname)} (${pathname}).`,
      eventType,
      startAt: now,
      endAt: new Date(now.getTime() + 30 * 60 * 1000),
      scheduledDate: nowParts.isoDate,
      scheduledTime,
    };
  }

  const targetDateIso = resolveTargetIsoDate(lower, timezone, now);
  const time = resolveTime(lower, 11);
  const durationMinutes = resolveDurationMinutes(lower);
  const hhmm = `${String(time.hour).padStart(2, "0")}:${String(
    time.minute
  ).padStart(2, "0")}`;

  const startAt = new Date(localDateTimeToUtcIso(targetDateIso, hhmm, timezone));
  const endAt = new Date(startAt.getTime() + durationMinutes * 60 * 1000);

  return {
    actionType: "create_calendar_event",
    title,
    description: `Solicitud iniciada desde ${getRouteContextLabel(pathname)} (${pathname}): "${prompt.trim()}"`,
    eventType,
    startAt,
    endAt,
    scheduledDate: targetDateIso,
    scheduledTime: `${hhmm}:00`,
  };
}

export function buildCalendarProposalReasoning(params: {
  startAtIso: string;
  endAtIso: string;
  conflicts: ConflictSummary[];
  pathname: string;
  timezone?: string;
}): string {
  const tz = params.timezone ?? DEFAULT_TIMEZONE;
  const routeLabel = getRouteContextLabel(params.pathname);
  const slotLabel = formatDateTimeInTimezone(params.startAtIso, tz);

  if (params.conflicts.length === 0) {
    return `Verifiqué el calendario real desde ${routeLabel}: la franja del ${slotLabel} está disponible sin superposiciones. Al aprobar se creará el evento con recordatorio automático de 24h activado.`;
  }

  const conflictTitles = params.conflicts
    .map((c) => `"${c.title}" (${formatDateTimeInTimezone(c.start_at, tz)})`)
    .join(", ");

  return `Detecté ${params.conflicts.length} choque(s) real(es) en tu calendario para el ${slotLabel}: ${conflictTitles}. Puedes rechazar esta propuesta y pedir otro horario, o aprobar igualmente si deseas superponerlo.`;
}

export function extractProposalPayload(
  proposal: AiActionProposalRow,
  timezone: string = DEFAULT_TIMEZONE
): AiProposalPayload | null {
  if (
    !proposal.payload ||
    typeof proposal.payload !== "object" ||
    Array.isArray(proposal.payload)
  ) {
    return null;
  }

  const raw = proposal.payload as Record<string, Json | undefined>;

  if (proposal.action_type === "create_calendar_event") {
    const startAt = typeof raw.start_at === "string" ? raw.start_at : null;
    const endAt = typeof raw.end_at === "string" ? raw.end_at : null;
    if (!startAt || !endAt) return null;

    const startDt = new Date(startAt);
    const endDt = new Date(endAt);
    if (
      Number.isNaN(startDt.getTime()) ||
      Number.isNaN(endDt.getTime()) ||
      endDt.getTime() <= startDt.getTime()
    ) {
      return null;
    }

    const rawConflicts = Array.isArray(raw.conflicts) ? raw.conflicts : [];
    const conflicts: ConflictSummary[] = rawConflicts
      .filter(
        (item): item is Record<string, Json> =>
          Boolean(item) && typeof item === "object" && !Array.isArray(item)
      )
      .map((item) => ({
        id: String(item.id ?? ""),
        title: String(item.title ?? "Evento"),
        start_at: String(item.start_at ?? ""),
        end_at: String(item.end_at ?? ""),
      }));

    const eventType: CalendarEventType =
      typeof raw.event_type === "string" &&
      VALID_CALENDAR_EVENT_TYPES.has(raw.event_type as CalendarEventType)
        ? (raw.event_type as CalendarEventType)
        : "showing";

    return {
      kind: "create_calendar_event",
      title: typeof raw.title === "string" ? raw.title : proposal.title,
      description: typeof raw.description === "string" ? raw.description : "",
      event_type: eventType,
      start_at: startDt.toISOString(),
      end_at: endDt.toISOString(),
      reminder_24h_enabled:
        typeof raw.reminder_24h_enabled === "boolean"
          ? raw.reminder_24h_enabled
          : true,
      deal_id: typeof raw.deal_id === "string" ? raw.deal_id : null,
      property_id: typeof raw.property_id === "string" ? raw.property_id : null,
      contact_id: typeof raw.contact_id === "string" ? raw.contact_id : null,
      context_pathname:
        typeof raw.context_pathname === "string" ? raw.context_pathname : "/",
      conflicts,
      created_event_id:
        typeof raw.created_event_id === "string"
          ? raw.created_event_id
          : undefined,
    };
  }

  if (proposal.action_type === "add_daily_schedule_item") {
    const rawDate =
      typeof raw.scheduled_date === "string" &&
      isValidIsoCalendarDate(raw.scheduled_date)
        ? raw.scheduled_date
        : getOrgTodayIsoDate(timezone);
    return {
      kind: "add_daily_schedule_item",
      title: typeof raw.title === "string" ? raw.title : proposal.title,
      scheduled_date: rawDate,
      scheduled_time:
        typeof raw.scheduled_time === "string" ? raw.scheduled_time : null,
      source: "ai",
      context_pathname:
        typeof raw.context_pathname === "string" ? raw.context_pathname : "/",
      created_item_id:
        typeof raw.created_item_id === "string"
          ? raw.created_item_id
          : undefined,
    };
  }

  if (proposal.action_type === "create_task") {
    const p = raw.priority;
    const priority: TaskPriority =
      p === "urgent" || p === "high" || p === "medium" || p === "low"
        ? p
        : "medium";
    return {
      kind: "create_task",
      title: typeof raw.title === "string" ? raw.title : proposal.title,
      description: typeof raw.description === "string" ? raw.description : "",
      priority,
      context_pathname:
        typeof raw.context_pathname === "string" ? raw.context_pathname : "/",
      created_task_id:
        typeof raw.created_task_id === "string"
          ? raw.created_task_id
          : undefined,
    };
  }

  if (proposal.action_type === "create_property") {
    const safePrice =
      typeof raw.price === "number" &&
      Number.isFinite(raw.price) &&
      raw.price >= 0 &&
      raw.price <= MAX_MONEY_AMOUNT
        ? raw.price
        : null;
    return {
      kind: "create_property",
      title: typeof raw.title === "string" ? raw.title : proposal.title,
      operation_type: raw.operation_type === "rent" ? "rent" : "sale",
      status: "available",
      price: safePrice,
      currency: raw.currency === "ARS" ? "ARS" : "USD",
      neighborhood:
        typeof raw.neighborhood === "string" ? raw.neighborhood : null,
      description: typeof raw.description === "string" ? raw.description : null,
      context_pathname:
        typeof raw.context_pathname === "string" ? raw.context_pathname : "/",
      created_property_id:
        typeof raw.created_property_id === "string"
          ? raw.created_property_id
          : undefined,
    };
  }

  if (proposal.action_type === "create_contact") {
    const rawRoles = Array.isArray(raw.contact_roles)
      ? raw.contact_roles.filter(
          (r): r is ContactRole =>
            typeof r === "string" && VALID_CONTACT_ROLES.has(r as ContactRole)
        )
      : (["lead"] as ContactRole[]);
    return {
      kind: "create_contact",
      full_name:
        typeof raw.full_name === "string" ? raw.full_name : proposal.title,
      phone: typeof raw.phone === "string" ? raw.phone : null,
      email: typeof raw.email === "string" ? raw.email : null,
      contact_roles: rawRoles.length > 0 ? rawRoles : ["lead"],
      currency: raw.currency === "ARS" ? "ARS" : "USD",
      notes: typeof raw.notes === "string" ? raw.notes : null,
      context_pathname:
        typeof raw.context_pathname === "string" ? raw.context_pathname : "/",
      created_contact_id:
        typeof raw.created_contact_id === "string"
          ? raw.created_contact_id
          : undefined,
    };
  }

  if (proposal.action_type === "enable_human_takeover") {
    const convId =
      typeof raw.conversation_id === "string"
        ? raw.conversation_id
        : proposal.conversation_id;
    if (!convId) return null;
    return {
      kind: "enable_human_takeover",
      conversation_id: convId,
      reason:
        typeof raw.reason === "string"
          ? raw.reason
          : "Atención humana solicitada",
      context_pathname:
        typeof raw.context_pathname === "string" ? raw.context_pathname : "/",
    };
  }

  return null;
}

export function mapCalendarRowsToConflicts(
  rows: Pick<CalendarEventRow, "id" | "title" | "start_at" | "end_at">[]
): ConflictSummary[] {
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    start_at: row.start_at,
    end_at: row.end_at,
  }));
}
