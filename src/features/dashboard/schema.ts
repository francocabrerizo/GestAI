import { z } from "zod";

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
});

export const completeDailyScheduleItemSchema = z.object({
  itemId: z.string().uuid("ID de ítem de cronograma inválido."),
});

export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type CreateDailyScheduleItemInput = z.infer<
  typeof createDailyScheduleItemSchema
>;
