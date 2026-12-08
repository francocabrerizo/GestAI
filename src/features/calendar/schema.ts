import { z } from "zod";
import { isValidIsoCalendarDate } from "@/shared/db/tenant-guards";

export const CALENDAR_EVENT_TYPES = [
  "showing",
  "deadline",
  "meeting",
  "maintenance",
  "other",
] as const;

export const CALENDAR_EVENT_STATUSES = [
  "scheduled",
  "confirmed",
  "completed",
  "canceled",
] as const;

const optionalUuid = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : undefined))
  .refine(
    (val) =>
      val === undefined ||
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val),
    "Identificador UUID inválido."
  );

const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;

const baseCalendarEventFields = {
  title: z
    .string()
    .trim()
    .min(2, "Escribe un título de al menos 2 caracteres.")
    .max(180, "El título es demasiado largo."),
  description: z
    .string()
    .trim()
    .max(600, "La descripción no puede superar los 600 caracteres.")
    .optional()
    .or(z.literal("")),
  eventType: z.enum(CALENDAR_EVENT_TYPES).default("showing"),
  date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Selecciona una fecha válida.")
    .refine(isValidIsoCalendarDate, "La fecha seleccionada no existe en el calendario."),
  startTime: z
    .string()
    .trim()
    .regex(timeRegex, "Indica hora de inicio válida (HH:MM)."),
  endTime: z
    .string()
    .trim()
    .regex(timeRegex, "Indica hora de fin válida (HH:MM)."),
  assignedTo: optionalUuid,
  propertyId: optionalUuid,
  contactId: optionalUuid,
  dealId: optionalUuid,
  reminder24hEnabled: z.boolean().default(true),
  syncToDailySchedule: z.boolean().default(true),
  allowOverlap: z.boolean().optional().default(false),
};

export const createCalendarEventSchema = z
  .object(baseCalendarEventFields)
  .refine((val) => val.endTime > val.startTime, {
    message: "La hora de finalización debe ser posterior a la hora de inicio.",
    path: ["endTime"],
  });

export const updateCalendarEventSchema = z
  .object({
    ...baseCalendarEventFields,
    eventId: z.string().uuid("ID de evento inválido."),
    status: z.enum(CALENDAR_EVENT_STATUSES).default("scheduled"),
  })
  .refine((val) => val.endTime > val.startTime, {
    message: "La hora de finalización debe ser posterior a la hora de inicio.",
    path: ["endTime"],
  });

export const updateCalendarEventStatusSchema = z.object({
  eventId: z.string().uuid("ID de evento inválido."),
  status: z.enum(CALENDAR_EVENT_STATUSES),
});

export type CreateCalendarEventInput = z.input<typeof createCalendarEventSchema>;
export type UpdateCalendarEventInput = z.input<typeof updateCalendarEventSchema>;
