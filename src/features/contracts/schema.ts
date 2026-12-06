import { z } from "zod";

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
    const num =
      typeof val === "number" ? val : Number(val.trim().replace(",", "."));
    return Number.isFinite(num) ? num : Number.NaN;
  })
  .refine(
    (val) => !Number.isNaN(val) && val >= 0,
    "Ingresa un número válido mayor o igual a 0."
  );

const optionalPositiveNumber = z
  .union([z.number(), z.string()])
  .optional()
  .transform((val) => {
    if (val === undefined || val === null) return undefined;
    if (typeof val === "number") return Number.isFinite(val) ? val : undefined;
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    const num = Number(trimmed.replace(",", "."));
    return Number.isFinite(num) ? num : Number.NaN;
  })
  .refine(
    (val) => val === undefined || (!Number.isNaN(val) && val >= 0),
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
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha de inicio inválida."),
    endDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha de vencimiento inválida."),
    monthlyRent: positiveNumber,
    currency: z.enum(["ARS", "USD"]).default("ARS"),
    securityDeposit: optionalPositiveNumber,
    ownerCommissionPct: positiveNumber.refine(
      (v) => v <= 100,
      "La comisión no puede superar el 100%."
    ),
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
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha de próximo ajuste inválida.")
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
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida.")
    .optional()
    .or(z.literal("")),
});

export const generateOwnerSettlementSchema = z.object({
  contractId: z.string().uuid("Contrato inválido."),
  periodMonth: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}$/, "Indica el período en formato AAAA-MM."),
  rentAmount: positiveNumber,
  commissionPct: positiveNumber.refine((v) => v <= 100),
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
    .regex(/^\d{4}-\d{2}$/, "Período inválido."),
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
