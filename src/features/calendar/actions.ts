"use server";

import { revalidatePath } from "next/cache";
import {
  assertPermission,
  hasAnyPermission,
  PERMISSIONS,
} from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import type { CalendarEventRow, CalendarEventStatus } from "@/shared/db/types";
import { localDateTimeToUtcIso } from "@/shared/lib/dates";
import type { CalendarEventViewItem } from "./domain";
import {
  createCalendarEventRecord,
  findCalendarConflicts,
  listCalendarEventsForMonth,
  listCalendarEventsForRange,
  sendCalendarEventReminderRecord,
  updateCalendarEventRecord,
  updateCalendarEventStatusRecord,
  type CalendarConflictSummary,
  type SendCalendarReminderResult,
} from "./repository";
import {
  createCalendarEventSchema,
  updateCalendarEventSchema,
  updateCalendarEventStatusSchema,
  type CreateCalendarEventInput,
  type UpdateCalendarEventInput,
} from "./schema";

export interface CalendarMutationResult<T = void> {
  ok: boolean;
  data?: T;
  dealAdvanced?: boolean;
  conflicts?: CalendarConflictSummary[];
  error?: string;
}

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function createCalendarEventAction(
  input: CreateCalendarEventInput
): Promise<CalendarMutationResult<CalendarEventRow>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.CALENDAR_WRITE);

  const parsed = createCalendarEventSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Revisa los datos del evento.",
    };
  }

  const startAtIso = localDateTimeToUtcIso(
    parsed.data.date,
    parsed.data.startTime,
    ctx.organization.timezone
  );
  const endAtIso = localDateTimeToUtcIso(
    parsed.data.date,
    parsed.data.endTime,
    ctx.organization.timezone
  );

  if (!parsed.data.allowOverlap) {
    const conflicts = await findCalendarConflicts({
      organizationId: ctx.organization.id,
      startAtIso,
      endAtIso,
      assignedTo: parsed.data.assignedTo ?? ctx.user.id,
    });

    if (conflicts.length > 0) {
      return {
        ok: false,
        conflicts,
        error: `Existe superposición horaria con "${conflicts[0].title}". Ajusta el horario o confirma guardar igualmente.`,
      };
    }
  }

  try {
    const { event, dealAdvanced } = await createCalendarEventRecord({
      organizationId: ctx.organization.id,
      timezone: ctx.organization.timezone,
      actorUserId: ctx.user.id,
      title: parsed.data.title,
      description: parsed.data.description,
      eventType: parsed.data.eventType,
      date: parsed.data.date,
      startTime: parsed.data.startTime,
      endTime: parsed.data.endTime,
      assignedTo: parsed.data.assignedTo,
      propertyId: parsed.data.propertyId,
      contactId: parsed.data.contactId,
      dealId: parsed.data.dealId,
      reminder24hEnabled: parsed.data.reminder24hEnabled,
      syncToDailySchedule: parsed.data.syncToDailySchedule,
    });

    revalidatePath("/calendar");
    revalidatePath("/pipeline");
    revalidatePath("/");
    return { ok: true, data: event, dealAdvanced };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "No se pudo crear el evento.",
    };
  }
}

export async function updateCalendarEventAction(
  input: UpdateCalendarEventInput
): Promise<CalendarMutationResult<CalendarEventRow>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.CALENDAR_WRITE);

  const parsed = updateCalendarEventSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Revisa los campos del evento.",
    };
  }

  const startAtIso = localDateTimeToUtcIso(
    parsed.data.date,
    parsed.data.startTime,
    ctx.organization.timezone
  );
  const endAtIso = localDateTimeToUtcIso(
    parsed.data.date,
    parsed.data.endTime,
    ctx.organization.timezone
  );

  if (
    !parsed.data.allowOverlap &&
    (parsed.data.status === "scheduled" || parsed.data.status === "confirmed")
  ) {
    const conflicts = await findCalendarConflicts({
      organizationId: ctx.organization.id,
      startAtIso,
      endAtIso,
      assignedTo: parsed.data.assignedTo ?? ctx.user.id,
      excludeEventId: parsed.data.eventId,
    });

    if (conflicts.length > 0) {
      return {
        ok: false,
        conflicts,
        error: `Existe superposición horaria con "${conflicts[0].title}".`,
      };
    }
  }

  try {
    const event = await updateCalendarEventRecord({
      organizationId: ctx.organization.id,
      timezone: ctx.organization.timezone,
      actorUserId: ctx.user.id,
      eventId: parsed.data.eventId,
      title: parsed.data.title,
      description: parsed.data.description,
      eventType: parsed.data.eventType,
      status: parsed.data.status,
      date: parsed.data.date,
      startTime: parsed.data.startTime,
      endTime: parsed.data.endTime,
      assignedTo: parsed.data.assignedTo,
      propertyId: parsed.data.propertyId,
      contactId: parsed.data.contactId,
      dealId: parsed.data.dealId,
      reminder24hEnabled: parsed.data.reminder24hEnabled,
    });

    revalidatePath("/calendar");
    return { ok: true, data: event };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo actualizar el evento.",
    };
  }
}

export async function updateCalendarEventStatusAction(input: {
  eventId: string;
  status: CalendarEventStatus;
}): Promise<CalendarMutationResult<CalendarEventRow>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.CALENDAR_WRITE);

  const parsed = updateCalendarEventStatusSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Estado o evento inválido." };
  }

  try {
    const event = await updateCalendarEventStatusRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      eventId: parsed.data.eventId,
      status: parsed.data.status,
    });

    revalidatePath("/calendar");
    return { ok: true, data: event };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo actualizar el estado.",
    };
  }
}

export async function getCalendarMonthEventsAction(input: {
  year: number;
  monthIndex: number;
}): Promise<CalendarMutationResult<CalendarEventViewItem[]>> {
  const ctx = await getAuthContext();
  if (
    !hasAnyPermission(ctx, [
      PERMISSIONS.CALENDAR_READ,
      PERMISSIONS.CALENDAR_WRITE,
    ])
  ) {
    return { ok: false, error: "Sin permisos para consultar el calendario." };
  }

  if (
    !Number.isInteger(input.year) ||
    input.year < 2000 ||
    input.year > 2100 ||
    !Number.isInteger(input.monthIndex) ||
    input.monthIndex < 0 ||
    input.monthIndex > 11
  ) {
    return { ok: false, error: "Mes de calendario inválido." };
  }

  try {
    const events = await listCalendarEventsForMonth({
      organizationId: ctx.organization.id,
      year: input.year,
      monthIndex: input.monthIndex,
      timezone: ctx.organization.timezone,
    });
    return { ok: true, data: events };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudieron cargar los eventos del mes.",
    };
  }
}

export async function getCalendarRangeEventsAction(input: {
  startIsoDate: string;
  endIsoDate: string;
}): Promise<CalendarMutationResult<CalendarEventViewItem[]>> {
  const ctx = await getAuthContext();
  if (
    !hasAnyPermission(ctx, [
      PERMISSIONS.CALENDAR_READ,
      PERMISSIONS.CALENDAR_WRITE,
    ])
  ) {
    return { ok: false, error: "Sin permisos para consultar el calendario." };
  }

  if (
    !ISO_DATE_REGEX.test(input.startIsoDate) ||
    !ISO_DATE_REGEX.test(input.endIsoDate) ||
    input.endIsoDate < input.startIsoDate
  ) {
    return { ok: false, error: "Rango de fechas inválido." };
  }

  try {
    const events = await listCalendarEventsForRange({
      organizationId: ctx.organization.id,
      startIsoDate: input.startIsoDate,
      endIsoDate: input.endIsoDate,
      timezone: ctx.organization.timezone,
    });
    return { ok: true, data: events };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudieron cargar los eventos de la semana.",
    };
  }
}

export async function sendCalendarEventReminderAction(
  eventId: string
): Promise<CalendarMutationResult<SendCalendarReminderResult>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.CALENDAR_WRITE);

  if (!UUID_REGEX.test(eventId)) {
    return { ok: false, error: "Identificador de evento inválido." };
  }

  try {
    const result = await sendCalendarEventReminderRecord({
      organizationId: ctx.organization.id,
      organizationName: ctx.organization.name,
      actorUserId: ctx.user.id,
      eventId,
      timezone: ctx.organization.timezone,
    });

    if (result.sent) {
      revalidatePath("/calendar");
    }

    return { ok: true, data: result };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo procesar el recordatorio.",
    };
  }
}
