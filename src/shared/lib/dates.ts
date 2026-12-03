import type { Region } from "@/shared/db/types";

export const DEFAULT_TIMEZONE_BY_REGION: Record<Region, string> = {
  AR: "America/Argentina/Buenos_Aires",
  US: "America/New_York",
};

export const DEFAULT_TIMEZONE = DEFAULT_TIMEZONE_BY_REGION.AR;

export type WeekdayKey = "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";

const WEEKDAY_SHORT_MAP: Record<string, WeekdayKey> = {
  sun: "sun",
  mon: "mon",
  tue: "tue",
  wed: "wed",
  thu: "thu",
  fri: "fri",
  sat: "sat",
};

const WEEKDAY_INDEX_MAP: Record<WeekdayKey, number> = {
  sun: 0,
  mon: 1,
  tue: 2,
  wed: 3,
  thu: 4,
  fri: 5,
  sat: 6,
};

export function isValidIanaTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

export function resolveOrganizationTimezone(
  timezone?: string | null,
  region?: Region | null
): string {
  const trimmed = timezone?.trim();
  if (trimmed && isValidIanaTimezone(trimmed)) {
    return trimmed;
  }
  if (region === "US") {
    return DEFAULT_TIMEZONE_BY_REGION.US;
  }
  return DEFAULT_TIMEZONE_BY_REGION.AR;
}

export interface OrgDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour: number; // 0..23
  minute: number; // 0..59
  weekday: WeekdayKey;
  weekdayIndex: number; // 0 = Sun .. 6 = Sat
  isoDate: string; // YYYY-MM-DD
  monthIso: string; // YYYY-MM
  periodMonthDate: string; // YYYY-MM-01
  hhmm: string; // HH:MM
}

export function getOrgDateParts(
  timezone: string,
  date: Date = new Date()
): OrgDateParts {
  const tz = resolveOrganizationTimezone(timezone);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(date);
  const map = new Map<string, string>();
  for (const part of parts) {
    if (part.type !== "literal") {
      map.set(part.type, part.value);
    }
  }

  const year = Number(map.get("year") ?? "1970");
  const month = Number(map.get("month") ?? "1");
  const day = Number(map.get("day") ?? "1");
  const rawHour = Number(map.get("hour") ?? "0");
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.get("minute") ?? "0");
  const weekdayRaw = (map.get("weekday") ?? "mon").slice(0, 3).toLowerCase();
  const weekday: WeekdayKey = WEEKDAY_SHORT_MAP[weekdayRaw] ?? "mon";

  const yStr = String(year).padStart(4, "0");
  const mStr = String(month).padStart(2, "0");
  const dStr = String(day).padStart(2, "0");
  const hStr = String(hour).padStart(2, "0");
  const minStr = String(minute).padStart(2, "0");

  return {
    year,
    month,
    day,
    hour,
    minute,
    weekday,
    weekdayIndex: WEEKDAY_INDEX_MAP[weekday],
    isoDate: `${yStr}-${mStr}-${dStr}`,
    monthIso: `${yStr}-${mStr}`,
    periodMonthDate: `${yStr}-${mStr}-01`,
    hhmm: `${hStr}:${minStr}`,
  };
}

export function getOrgTodayIsoDate(
  timezone: string,
  now: Date = new Date()
): string {
  return getOrgDateParts(timezone, now).isoDate;
}

export function getOrgCurrentMonthIso(
  timezone: string,
  now: Date = new Date()
): string {
  return getOrgDateParts(timezone, now).monthIso;
}

export function getOrgPeriodMonthDate(
  timezone: string,
  now: Date = new Date()
): string {
  return getOrgDateParts(timezone, now).periodMonthDate;
}

export function extractIsoDateInTimezone(
  isoString: string,
  timezone: string
): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return getOrgTodayIsoDate(timezone);
  }
  return getOrgDateParts(timezone, date).isoDate;
}

export function extractTimeInTimezone(
  isoString: string,
  timezone: string
): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return "09:00";
  }
  return getOrgDateParts(timezone, date).hhmm;
}

export function formatLongDateInTimezone(
  timezone: string,
  date: Date = new Date()
): string {
  const tz = resolveOrganizationTimezone(timezone);
  const formatted = new Intl.DateTimeFormat("es-AR", {
    timeZone: tz,
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(date);

  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function formatDateTimeInTimezone(
  isoString: string,
  timezone: string
): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;

  const tz = resolveOrganizationTimezone(timezone);
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: tz,
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

/**
 * Convierte una fecha/hora de pared (`YYYY-MM-DD`, `HH:MM`) en la zona horaria
 * de la organización hacia un timestamp UTC ISO exacto, evitando sesgos cuando
 * el contenedor Docker del VPS corre en UTC.
 */
export function localDateTimeToUtcIso(
  dateIso: string,
  timeHHMM: string,
  timezone: string
): string {
  const tz = resolveOrganizationTimezone(timezone);
  const [y, m, d] = dateIso.split("-").map(Number);
  const [hh, mm] = timeHHMM.split(":").map(Number);

  // Primera aproximación tratando la hora de pared como UTC
  const wallUtcMs = Date.UTC(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0);

  // Medir el desfase de esa zona horaria en ese instante (maneja DST automáticamente)
  const computeOffsetMs = (utcMs: number): number => {
    const p = getOrgDateParts(tz, new Date(utcMs));
    const representedAsUtcMs = Date.UTC(
      p.year,
      p.month - 1,
      p.day,
      p.hour,
      p.minute,
      0,
      0
    );
    return representedAsUtcMs - utcMs;
  };

  const offset1 = computeOffsetMs(wallUtcMs);
  const candidate1 = wallUtcMs - offset1;
  // Segunda pasada para exactitud en fronteras de horario de verano (DST)
  const offset2 = computeOffsetMs(candidate1);
  return new Date(wallUtcMs - offset2).toISOString();
}

export function addMonthsToIsoDate(isoDate: string, months: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) return isoDate;

  const targetMonthZero = month - 1 + months;
  const targetYear = year + Math.floor(targetMonthZero / 12);
  const normalizedMonth = ((targetMonthZero % 12) + 12) % 12;
  const lastDayOfMonth = new Date(
    Date.UTC(targetYear, normalizedMonth + 1, 0)
  ).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfMonth);

  return `${String(targetYear).padStart(4, "0")}-${String(
    normalizedMonth + 1
  ).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
}

export function shiftIsoDateDays(isoDate: string, deltaDays: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) return isoDate;
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays, 12, 0, 0));
  const y = String(dt.getUTCFullYear()).padStart(4, "0");
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export interface BusinessHoursEvaluation {
  configured: boolean;
  isWithinBusinessHours: boolean;
  allowAiAutoReply: boolean;
  localHhmm: string;
  localWeekday: WeekdayKey;
  reason: string;
}

interface DayWindow {
  start?: string;
  end?: string;
  closed?: boolean;
}

function parseMinutes(hhmm: unknown): number | null {
  if (typeof hhmm !== "string") return null;
  const match = hhmm.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Evalúa `organizations.business_hours` en la zona horaria real del tenant
 * para controlar el horario de auto-respuesta de Gest AI.
 *
 * Formatos soportados en `business_hours` JSONB:
 * - `{}` (vacío): horario abierto por defecto -> permite respuesta IA si `ai_auto_reply_enabled = true`.
 * - `{ mode: "always" | "after_hours_only" | "business_hours_only", days: { mon: { start: "09:00", end: "18:00" }, ... } }`
 * - `{ mon: { start: "09:00", end: "18:00" }, sat: { closed: true }, ... }`
 * - `{ start: "09:00", end: "18:00", weekdays: [1,2,3,4,5], mode?: ... }`
 */
export function evaluateBusinessHoursForAi(
  businessHours: unknown,
  timezone: string,
  now: Date = new Date()
): BusinessHoursEvaluation {
  const parts = getOrgDateParts(timezone, now);
  const currentMins = parts.hour * 60 + parts.minute;

  if (
    !businessHours ||
    typeof businessHours !== "object" ||
    Array.isArray(businessHours) ||
    Object.keys(businessHours as Record<string, unknown>).length === 0
  ) {
    return {
      configured: false,
      isWithinBusinessHours: true,
      allowAiAutoReply: true,
      localHhmm: parts.hhmm,
      localWeekday: parts.weekday,
      reason: "Sin restricción de horario configurada (IA habilitada 24/7).",
    };
  }

  const config = businessHours as Record<string, unknown>;
  if (config.enabled === false) {
    return {
      configured: true,
      isWithinBusinessHours: true,
      allowAiAutoReply: true,
      localHhmm: parts.hhmm,
      localWeekday: parts.weekday,
      reason: "Restricción de horarios desactivada.",
    };
  }

  const rawMode = String(config.ai_mode ?? config.mode ?? "always")
    .trim()
    .toLowerCase();

  let isOpen = false;
  let hasWindowRule = false;

  const daysObj =
    config.days && typeof config.days === "object" && !Array.isArray(config.days)
      ? (config.days as Record<string, unknown>)
      : config;

  const dayEntry = daysObj[parts.weekday];
  if (dayEntry !== undefined) {
    hasWindowRule = true;
    if (dayEntry === null) {
      isOpen = false;
    } else if (typeof dayEntry === "object" && !Array.isArray(dayEntry)) {
      const win = dayEntry as DayWindow;
      if (win.closed) {
        isOpen = false;
      } else {
        const startMins = parseMinutes(win.start);
        const endMins = parseMinutes(win.end);
        if (startMins !== null && endMins !== null) {
          isOpen = currentMins >= startMins && currentMins < endMins;
        }
      }
    }
  } else if (config.start && config.end) {
    hasWindowRule = true;
    const weekdays = Array.isArray(config.weekdays)
      ? config.weekdays.map(Number)
      : [1, 2, 3, 4, 5];
    const startMins = parseMinutes(config.start);
    const endMins = parseMinutes(config.end);
    if (
      weekdays.includes(parts.weekdayIndex) &&
      startMins !== null &&
      endMins !== null
    ) {
      isOpen = currentMins >= startMins && currentMins < endMins;
    }
  } else {
    isOpen = true;
  }

  if (rawMode === "after_hours_only") {
    const allow = hasWindowRule ? !isOpen : true;
    return {
      configured: true,
      isWithinBusinessHours: isOpen,
      allowAiAutoReply: allow,
      localHhmm: parts.hhmm,
      localWeekday: parts.weekday,
      reason: allow
        ? `Fuera de horario comercial (${parts.hhmm}): auto-respuesta IA activa.`
        : `Dentro de horario comercial (${parts.hhmm}): atención delegada al equipo humano.`,
    };
  }

  if (rawMode === "business_hours_only") {
    const allow = hasWindowRule ? isOpen : true;
    return {
      configured: true,
      isWithinBusinessHours: isOpen,
      allowAiAutoReply: allow,
      localHhmm: parts.hhmm,
      localWeekday: parts.weekday,
      reason: allow
        ? `Dentro de horario comercial (${parts.hhmm}): auto-respuesta IA activa.`
        : `Fuera de horario comercial (${parts.hhmm}): auto-respuesta IA pausada por configuración.`,
    };
  }

  return {
    configured: hasWindowRule,
    isWithinBusinessHours: isOpen,
    allowAiAutoReply: true,
    localHhmm: parts.hhmm,
    localWeekday: parts.weekday,
    reason: isOpen
      ? `Horario comercial (${parts.hhmm}): IA activa.`
      : `Fuera de horario comercial (${parts.hhmm}): IA asistida 24/7.`,
  };
}
