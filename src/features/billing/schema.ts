import { z } from "zod";

export const FINANCIAL_ENTRY_TYPES = [
  "rent_income",
  "commission_income",
  "owner_settlement",
  "maintenance_expense",
  "operating_expense",
  "other_income",
  "other_expense",
] as const;

export const FINANCIAL_DIRECTIONS = ["inflow", "outflow"] as const;
export const FINANCIAL_STATUSES = [
  "pending",
  "paid",
  "overdue",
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
    "Identificador inválido."
  );

const positiveAmount = z
  .union([z.number(), z.string()])
  .transform((val) => {
    const num =
      typeof val === "number" ? val : Number(val.trim().replace(",", "."));
    return Number.isFinite(num) ? num : Number.NaN;
  })
  .refine(
    (val) => !Number.isNaN(val) && val >= 0,
    "Ingresa un monto numérico válido mayor o igual a 0."
  );

export const createFinancialEntrySchema = z.object({
  entryType: z.enum(FINANCIAL_ENTRY_TYPES),
  direction: z.enum(FINANCIAL_DIRECTIONS),
  status: z.enum(FINANCIAL_STATUSES).default("pending"),
  periodMonth: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}$/, "Indica el período en formato AAAA-MM.")
    .optional()
    .or(z.literal("")),
  dueDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha de vencimiento inválida.")
    .optional()
    .or(z.literal("")),
  amount: positiveAmount,
  currency: z.enum(["USD", "ARS"]).default("ARS"),
  paymentMethod: z
    .string()
    .trim()
    .max(80)
    .optional()
    .or(z.literal("")),
  description: z
    .string()
    .trim()
    .min(2, "Describe brevemente el movimiento.")
    .max(300),
  propertyId: optionalUuid,
  contactId: optionalUuid,
  contractId: optionalUuid,
});

export const updateFinancialEntryStatusSchema = z.object({
  entryId: z.string().uuid("ID de movimiento inválido."),
  status: z.enum(FINANCIAL_STATUSES),
  paymentMethod: z.string().trim().max(80).optional().or(z.literal("")),
});

export type CreateFinancialEntryInput = z.input<
  typeof createFinancialEntrySchema
>;
