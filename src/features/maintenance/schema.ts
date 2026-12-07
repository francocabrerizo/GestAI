import { z } from "zod";

export const WORK_ORDER_CATEGORIES = [
  "plumbing",
  "electrical",
  "hvac",
  "painting",
  "locksmith",
  "appliance",
  "general",
] as const;

export const WORK_ORDER_PRIORITIES = [
  "urgent",
  "high",
  "medium",
  "low",
] as const;

export const WORK_ORDER_STATUSES = [
  "open",
  "scheduled",
  "in_progress",
  "completed",
  "canceled",
] as const;

export const WORK_ORDER_CHARGED_TO = ["owner", "tenant", "agency"] as const;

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

const optionalMoney = z
  .union([z.number(), z.string()])
  .optional()
  .transform((val) => {
    if (val === undefined || val === null) return undefined;
    if (typeof val === "number") return Number.isFinite(val) ? val : undefined;
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    const parsed = Number(trimmed.replace(",", "."));
    return Number.isFinite(parsed) ? parsed : Number.NaN;
  })
  .refine(
    (val) => val === undefined || (!Number.isNaN(val) && val >= 0),
    "Monto inválido."
  );

export const createWorkOrderSchema = z.object({
  propertyId: z.string().uuid("Selecciona una propiedad."),
  contractId: optionalUuid,
  reportedByContactId: optionalUuid,
  assignedMemberId: optionalUuid,
  title: z
    .string()
    .trim()
    .min(2, "Escribe un título para la orden.")
    .max(180),
  description: z.string().trim().max(800).optional().or(z.literal("")),
  category: z.enum(WORK_ORDER_CATEGORIES).default("general"),
  priority: z.enum(WORK_ORDER_PRIORITIES).default("medium"),
  scheduledFor: z.string().trim().optional().or(z.literal("")),
  estimatedCost: optionalMoney,
  currency: z.enum(["USD", "ARS"]).default("ARS"),
  chargedTo: z.enum(WORK_ORDER_CHARGED_TO).default("owner"),
});

export const updateWorkOrderStatusSchema = z.object({
  workOrderId: z.string().uuid("Orden inválida."),
  status: z.enum(WORK_ORDER_STATUSES),
  estimatedCost: optionalMoney,
  actualCost: optionalMoney,
  assignedMemberId: optionalUuid,
  chargedTo: z.enum(WORK_ORDER_CHARGED_TO).optional(),
});

export const createServiceReviewSchema = z.object({
  workOrderId: z.string().uuid("Orden inválida."),
  memberId: z.string().uuid("Técnico o miembro inválido."),
  contactId: optionalUuid,
  score: z.coerce
    .number()
    .int()
    .min(1, "La calificación mínima es 1.")
    .max(10, "La calificación máxima es 10."),
  comment: z.string().trim().max(600).optional().or(z.literal("")),
  sourceChannel: z.enum(["whatsapp", "manual"]).default("manual"),
});

export type CreateWorkOrderInput = z.input<typeof createWorkOrderSchema>;
export type CreateServiceReviewInput = z.input<
  typeof createServiceReviewSchema
>;
