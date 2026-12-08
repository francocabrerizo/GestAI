"use server";

import { revalidatePath } from "next/cache";
import {
  assertPermission,
  hasAnyPermission,
  PERMISSIONS,
} from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import {
  applyManualContractAdjustmentRecord,
  createContractRecord,
  generateOwnerSettlementRecord,
  getSettlementPdfSignedUrl,
  recordRentPaymentRecord,
  recordTenantSurveyResponseRecord,
} from "./repository";
import {
  applyContractAdjustmentSchema,
  createContractSchema,
  generateOwnerSettlementSchema,
  recordRentPaymentSchema,
  recordTenantSurveySchema,
  type ApplyContractAdjustmentInput,
  type CreateContractInput,
  type GenerateOwnerSettlementInput,
} from "./schema";

export interface LeaseActionResult<T = void> {
  ok: boolean;
  data?: T;
  notice?: string;
  error?: string;
}

export async function createContractAction(
  input: CreateContractInput
): Promise<LeaseActionResult<{ contractId: string }>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.LEASES_WRITE);

  const parsed = createContractSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Revisa los datos del contrato.",
    };
  }

  try {
    const contractId = await createContractRecord({
      organizationId: ctx.organization.id,
      timezone: ctx.organization.timezone,
      actorUserId: ctx.user.id,
      propertyId: parsed.data.propertyId,
      tenantContactId: parsed.data.tenantContactId,
      ownerContactId: parsed.data.ownerContactId,
      status: parsed.data.status,
      startDate: parsed.data.startDate,
      endDate: parsed.data.endDate,
      monthlyRent: parsed.data.monthlyRent,
      currency: parsed.data.currency,
      securityDeposit: parsed.data.securityDeposit,
      ownerCommissionPct: parsed.data.ownerCommissionPct,
      paymentDueDay: parsed.data.paymentDueDay,
      adjustmentIndex: parsed.data.adjustmentIndex,
      adjustmentFrequencyMonths: parsed.data.adjustmentFrequencyMonths,
      nextAdjustmentDate: parsed.data.nextAdjustmentDate || undefined,
      notes: parsed.data.notes,
    });

    revalidatePath("/leases");
    revalidatePath("/properties");
    revalidatePath("/");
    return { ok: true, data: { contractId } };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "No se pudo crear el contrato.",
    };
  }
}

export async function applyContractAdjustmentAction(
  input: ApplyContractAdjustmentInput
): Promise<LeaseActionResult<{ previousRent: number; newRent: number }>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.LEASES_WRITE);

  const parsed = applyContractAdjustmentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        "Ingresa un porcentaje de ajuste válido.",
    };
  }

  try {
    const result = await applyManualContractAdjustmentRecord({
      organizationId: ctx.organization.id,
      timezone: ctx.organization.timezone,
      actorUserId: ctx.user.id,
      contractId: parsed.data.contractId,
      adjustmentPct: parsed.data.adjustmentPct,
      nextAdjustmentDate: parsed.data.nextAdjustmentDate || undefined,
    });

    revalidatePath("/leases");
    revalidatePath("/");
    return { ok: true, data: result };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "No se pudo aplicar el ajuste.",
    };
  }
}

export async function recordRentPaymentAction(input: {
  contractId: string;
  periodMonth: string;
  amount: number | string;
  paymentMethod?: string;
}): Promise<LeaseActionResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.LEASES_WRITE);
  assertPermission(ctx, PERMISSIONS.BILLING_WRITE);

  const parsed = recordRentPaymentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Revisa los datos del cobro mensual.",
    };
  }

  try {
    await recordRentPaymentRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      contractId: parsed.data.contractId,
      periodMonth: parsed.data.periodMonth,
      amount: parsed.data.amount,
      paymentMethod: parsed.data.paymentMethod || undefined,
    });

    revalidatePath("/leases");
    revalidatePath("/billing");
    revalidatePath("/");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "No se pudo registrar el cobro.",
    };
  }
}

export async function generateOwnerSettlementAction(
  input: GenerateOwnerSettlementInput
): Promise<
  LeaseActionResult<{
    entryId: string;
    pdfSignedUrl: string;
    whatsappSent: boolean;
  }>
> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.LEASES_WRITE);
  assertPermission(ctx, PERMISSIONS.BILLING_WRITE);

  const parsed = generateOwnerSettlementSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Revisa los montos de liquidación.",
    };
  }

  try {
    const result = await generateOwnerSettlementRecord({
      organizationId: ctx.organization.id,
      organizationName: ctx.organization.name,
      timezone: ctx.organization.timezone,
      actorUserId: ctx.user.id,
      contractId: parsed.data.contractId,
      periodMonth: parsed.data.periodMonth,
      rentAmount: parsed.data.rentAmount,
      commissionPct: parsed.data.commissionPct,
      deductionsAmount: parsed.data.deductionsAmount,
      deductionsNote: parsed.data.deductionsNote || undefined,
      sendViaWhatsApp: parsed.data.sendViaWhatsApp,
      settledWorkOrderIds: parsed.data.settledWorkOrderIds,
    });

    revalidatePath("/leases");
    revalidatePath("/billing");
    revalidatePath("/maintenance");
    revalidatePath("/");
    return {
      ok: true,
      data: {
        entryId: result.entryId,
        pdfSignedUrl: result.pdfSignedUrl,
        whatsappSent: result.whatsappSent,
      },
      notice: result.whatsappNotice,
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo generar la liquidación.",
    };
  }
}

export async function recordTenantSurveyAction(input: {
  contractId: string;
  periodLabel: string;
  score: number;
  feedback?: string;
}): Promise<LeaseActionResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.LEASES_WRITE);

  const parsed = recordTenantSurveySchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        "Revisa los campos de la encuesta trimestral.",
    };
  }

  try {
    await recordTenantSurveyResponseRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      contractId: parsed.data.contractId,
      periodLabel: parsed.data.periodLabel,
      score: parsed.data.score,
      feedback: parsed.data.feedback || undefined,
    });

    revalidatePath("/leases");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo registrar la encuesta.",
    };
  }
}

export async function getSettlementPdfUrlAction(
  entryId: string
): Promise<LeaseActionResult<{ url: string }>> {
  const ctx = await getAuthContext();
  if (
    !hasAnyPermission(ctx, [
      PERMISSIONS.LEASES_READ,
      PERMISSIONS.LEASES_WRITE,
      PERMISSIONS.BILLING_READ,
      PERMISSIONS.BILLING_WRITE,
    ])
  ) {
    return {
      ok: false,
      error: "No tienes permiso para descargar comprobantes de liquidación.",
    };
  }

  const cleanEntryId = (entryId ?? "").trim();
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      cleanEntryId
    )
  ) {
    return { ok: false, error: "Identificador de liquidación inválido." };
  }

  try {
    const url = await getSettlementPdfSignedUrl({
      organizationId: ctx.organization.id,
      entryId: cleanEntryId,
    });
    return { ok: true, data: { url } };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo generar el enlace seguro del PDF.",
    };
  }
}
