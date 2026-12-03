import { z } from "zod";

const optionalUuid = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : undefined))
  .refine(
    (val) =>
      val === undefined ||
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val),
    "Identificador inválido."
  );

export const createTaskSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "Escribe un título de al menos 2 caracteres.")
    .max(160, "El título es demasiado largo."),
  description: z
    .string()
    .trim()
    .max(500, "La descripción no puede superar los 500 caracteres.")
    .optional()
    .or(z.literal("")),
  priority: z.enum(["urgent", "high", "medium", "low"]).default("medium"),
  assignedTo: optionalUuid,
  propertyId: optionalUuid,
  contactId: optionalUuid,
  dealId: optionalUuid,
});

export const completeTaskSchema = z.object({
  taskId: z.string().uuid("ID de tarea inválido."),
});

export const createDailyScheduleItemSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "Escribe una actividad de al menos 2 caracteres.")
    .max(160, "El texto es demasiado largo."),
  scheduledTime: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Usa formato HH:MM válido.")
    .optional()
    .or(z.literal("")),
  relatedEntityType: z
    .enum(["property", "contact", "deal", "calendar_event"])
    .optional(),
  relatedEntityId: optionalUuid,
});

export const completeDailyScheduleItemSchema = z.object({
  itemId: z.string().uuid("ID de ítem de cronograma inválido."),
});

export type CreateTaskInput = z.input<typeof createTaskSchema>;
export type CreateDailyScheduleItemInput = z.input<
  typeof createDailyScheduleItemSchema
>;
