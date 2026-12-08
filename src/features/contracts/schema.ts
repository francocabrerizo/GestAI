import { z } from "zod";
import {
  isValidIsoCalendarDate,
  isValidIsoYearMonth,
} from "@/shared/db/tenant-guards";
import { MAX_MONEY_AMOUNT, parseLocalizedMoneyInput } from "@/shared/lib/money";

export const CONTRACT_STATUSES = [
  "draft",
  "active",
  "expiring",
  "terminated",
  "expired",
] as const;

export const ADJUSTMENT_INDICES = ["ICL", "IPC", "FIXED", "NONE"] as const;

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

const positiveNumber = z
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
    "Ingresa un monto válido entre 0 y 999.999.999.999,99."
  );

const percentageNumber = z
  .union([z.number(), z.string()])
  .transform((val) => {
    const num =
      typeof val === "number" ? val : Number(val.trim().replace(",", "."));
    return Number.isFinite(num) ? num : Number.NaN;
  })
  .refine(
    (val) => !Number.isNaN(val) && val >= 0 && val <= 100,
    "La comisión debe estar entre 0% y 100%."
  );

const optionalPositiveNumber = z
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
    "Número inválido."
  );

export const createContractSchema = z
  .object({
    propertyId: z.string().uuid("Selecciona una propiedad."),
    tenantContactId: z.string().uuid("Selecciona un inquilino."),
    ownerContactId: optionalUuid,
    status: z.enum(CONTRACT_STATUSES).default("active"),
    startDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha de inicio inválida.")
      .refine(isValidIsoCalendarDate, "La fecha de inicio no existe en el calendario."),
    endDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha de vencimiento inválida.")
      .refine(
        isValidIsoCalendarDate,
        "La fecha de vencimiento no existe en el calendario."
      ),
    monthlyRent: positiveNumber,
    currency: z.enum(["ARS", "USD"]).default("ARS"),
    securityDeposit: optionalPositiveNumber,
    ownerCommissionPct: percentageNumber,
    paymentDueDay: z.coerce.number().int().min(1).max(28).default(10),
    adjustmentIndex: z.enum(ADJUSTMENT_INDICES).default("ICL"),
    adjustmentFrequencyMonths: z.coerce
      .number()
      .int()
      .min(1)
      .max(24)
      .optional(),
    nextAdjustmentDate: z
      .string()
      .trim()
      .refine(
        (val) => val === "" || isValidIsoCalendarDate(val),
        "Fecha de próximo ajuste inválida."
      )
      .optional()
      .or(z.literal("")),
    notes: z.string().trim().max(800).optional().or(z.literal("")),
  })
  .refine((val) => val.endDate > val.startDate, {
    message: "La fecha de finalización debe ser posterior al inicio.",
    path: ["endDate"],
  });

export const applyContractAdjustmentSchema = z.object({
  contractId: z.string().uuid("Contrato inválido."),
  adjustmentPct: z
    .union([z.number(), z.string()])
    .transform((val) =>
      typeof val === "number" ? val : Number(val.trim().replace(",", "."))
    )
    .refine(
      (val) => Number.isFinite(val) && val > -50 && val <= 500,
      "Ingresa un porcentaje de ajuste válido (ej. 12.5)."
    ),
  nextAdjustmentDate: z
    .string()
    .trim()
    .refine(
      (val) => val === "" || isValidIsoCalendarDate(val),
      "Fecha inválida."
    )
    .optional()
    .or(z.literal("")),
});

export const generateOwnerSettlementSchema = z.object({
  contractId: z.string().uuid("Contrato inválido."),
  periodMonth: z
    .string()
    .trim()
    .refine(isValidIsoYearMonth, "Indica el período en formato AAAA-MM válido."),
  rentAmount: positiveNumber,
  commissionPct: percentageNumber,
  deductionsAmount: positiveNumber.default(0),
  deductionsNote: z.string().trim().max(300).optional().or(z.literal("")),
  sendViaWhatsApp: z.boolean().default(false),
  settledWorkOrderIds: z.array(z.string().uuid()).optional().default([]),
});

export const recordRentPaymentSchema = z.object({
  contractId: z.string().uuid("Contrato inválido."),
  periodMonth: z
    .string()
    .trim()
    .refine(isValidIsoYearMonth, "Período inválido."),
  amount: positiveNumber,
  paymentMethod: z.string().trim().max(80).optional().or(z.literal("")),
});

export const recordTenantSurveySchema = z.object({
  contractId: z.string().uuid("Contrato inválido."),
  periodLabel: z.string().trim().min(2).max(60),
  score: z.coerce.number().int().min(1).max(10),
  feedback: z.string().trim().max(600).optional().or(z.literal("")),
});

export type CreateContractInput = z.input<typeof createContractSchema>;
export type ApplyContractAdjustmentInput = z.input<
  typeof applyContractAdjustmentSchema
>;
export type GenerateOwnerSettlementInput = z.input<
  typeof generateOwnerSettlementSchema
>;
