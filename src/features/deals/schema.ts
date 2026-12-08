import { z } from "zod";
import { isValidIsoCalendarDate } from "@/shared/db/tenant-guards";
import { MAX_MONEY_AMOUNT, parseLocalizedMoneyInput } from "@/shared/lib/money";

export const DEAL_STAGES = [
  "ai_qualified",
  "visit_pending",
  "negotiation",
  "reserved",
  "closed",
] as const;

export const DEAL_STATUSES = ["open", "won", "lost"] as const;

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

const optionalNumber = z
  .union([z.number(), z.string()])
  .optional()
  .transform((val) => {
    if (val === undefined || val === null) return undefined;
    if (typeof val === "number") {
      return Number.isFinite(val) && val >= 0 && val <= MAX_MONEY_AMOUNT
        ? val
        : Number.NaN;
    }
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    const parsed = parseLocalizedMoneyInput(trimmed);
    return parsed === null ? Number.NaN : parsed;
  })
  .refine(
    (val) =>
      val === undefined ||
      (!Number.isNaN(val) && val >= 0 && val <= MAX_MONEY_AMOUNT),
    "El valor estimado debe ser un número válido mayor o igual a 0."
  );

const optionalIsoDate = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : undefined))
  .refine(
    (val) => val === undefined || isValidIsoCalendarDate(val),
    "Usa una fecha válida en formato AAAA-MM-DD."
  );

const dealBaseFields = {
  title: z
    .string()
    .trim()
    .min(2, "Escribe un título de al menos 2 caracteres.")
    .max(180, "El título es demasiado largo."),
  contactId: optionalUuid,
  propertyId: optionalUuid,
  assignedTo: optionalUuid,
  stage: z.enum(DEAL_STAGES).default("ai_qualified"),
  status: z.enum(DEAL_STATUSES).default("open"),
  estimatedValue: optionalNumber,
  currency: z.enum(["USD", "ARS"]).default("USD"),
  nextStep: z
    .string()
    .trim()
    .max(240, "El próximo paso no puede superar los 240 caracteres.")
    .optional()
    .or(z.literal("")),
  lastStatusNote: z
    .string()
    .trim()
    .max(400, "La nota de estado no puede superar los 400 caracteres.")
    .optional()
    .or(z.literal("")),
  aiSummary: z
    .string()
    .trim()
    .max(1200, "El resumen es demasiado largo.")
    .optional()
    .or(z.literal("")),
  expectedCloseDate: optionalIsoDate,
};

export const createDealSchema = z.object(dealBaseFields);

export const updateDealSchema = z.object({
  ...dealBaseFields,
  dealId: z.string().uuid("ID de oportunidad inválido."),
  clearAssignedTo: z.boolean().optional(),
});

export const moveDealStageSchema = z.object({
  dealId: z.string().uuid("ID de oportunidad inválido."),
  stage: z.enum(DEAL_STAGES),
});

export const assignDealSchema = z.object({
  dealId: z.string().uuid("ID de oportunidad inválido."),
  assignedTo: z.string().uuid("ID de agente inválido.").nullable(),
});

export const deleteDealSchema = z.object({
  dealId: z.string().uuid("ID de oportunidad inválido."),
});

export type CreateDealInput = z.input<typeof createDealSchema>;
export type UpdateDealInput = z.input<typeof updateDealSchema>;
