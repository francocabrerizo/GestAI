import { z } from "zod";
import {
  isValidIsoCalendarDate,
  isValidIsoYearMonth,
} from "@/shared/db/tenant-guards";
import { MAX_MONEY_AMOUNT, parseLocalizedMoneyInput } from "@/shared/lib/money";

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
    if (typeof val === "number") {
      return Number.isFinite(val) && val >= 0 && val <= MAX_MONEY_AMOUNT
        ? val
        : Number.NaN;
    }
    const parsed = parseLocalizedMoneyInput(val);
    return parsed === null ? Number.NaN : parsed;
  })
  .refine(
    (val) => !Number.isNaN(val) && val >= 0 && val <= MAX_MONEY_AMOUNT,
    "Ingresa un monto numérico válido entre 0 y 999.999.999.999,99."
  );

export const createFinancialEntrySchema = z.object({
  entryType: z.enum(FINANCIAL_ENTRY_TYPES),
  direction: z.enum(FINANCIAL_DIRECTIONS),
  status: z.enum(FINANCIAL_STATUSES).default("pending"),
  periodMonth: z
    .string()
    .trim()
    .refine(
      (val) => val === "" || isValidIsoYearMonth(val),
      "Indica el período en formato AAAA-MM válido."
    )
    .optional()
    .or(z.literal("")),
  dueDate: z
    .string()
    .trim()
    .refine(
      (val) => val === "" || isValidIsoCalendarDate(val),
      "Fecha de vencimiento inválida."
    )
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
