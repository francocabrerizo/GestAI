"use server";

import { revalidatePath } from "next/cache";
import { assertPermission, PERMISSIONS } from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import type { DealRow, DealStage } from "@/shared/db/types";
import {
  assignDealAgentRecord,
  createDealRecord,
  moveDealStageRecord,
  softDeleteDealRecord,
  updateDealRecord,
} from "./repository";
import {
  assignDealSchema,
  createDealSchema,
  deleteDealSchema,
  moveDealStageSchema,
  updateDealSchema,
  type CreateDealInput,
  type UpdateDealInput,
} from "./schema";

export interface DealMutationResult<T = void> {
  ok: boolean;
  data?: T;
  error?: string;
}

export async function createDealAction(
  input: CreateDealInput
): Promise<DealMutationResult<DealRow>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.DEALS_WRITE);

  const parsed = createDealSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        "Revisa los datos de la oportunidad.",
    };
  }

  try {
    const deal = await createDealRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      title: parsed.data.title,
      contactId: parsed.data.contactId,
      propertyId: parsed.data.propertyId,
      assignedTo: parsed.data.assignedTo,
      stage: parsed.data.stage,
      status: parsed.data.status,
      estimatedValue: parsed.data.estimatedValue,
      currency: parsed.data.currency,
      nextStep: parsed.data.nextStep,
      lastStatusNote: parsed.data.lastStatusNote,
      aiSummary: parsed.data.aiSummary,
      expectedCloseDate: parsed.data.expectedCloseDate,
    });

    revalidatePath("/pipeline");
    revalidatePath("/");
    return { ok: true, data: deal };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo crear la oportunidad.",
    };
  }
}

export async function updateDealAction(
  input: UpdateDealInput
): Promise<DealMutationResult<DealRow>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.DEALS_WRITE);

  const parsed = updateDealSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        "Revisa los campos de la oportunidad.",
    };
  }

  try {
    const deal = await updateDealRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      dealId: parsed.data.dealId,
      title: parsed.data.title,
      contactId: parsed.data.contactId,
      propertyId: parsed.data.propertyId,
      assignedTo: parsed.data.assignedTo,
      clearAssignedTo: parsed.data.clearAssignedTo,
      stage: parsed.data.stage,
      status: parsed.data.status,
      estimatedValue: parsed.data.estimatedValue,
      currency: parsed.data.currency,
      nextStep: parsed.data.nextStep,
      lastStatusNote: parsed.data.lastStatusNote,
      aiSummary: parsed.data.aiSummary,
      expectedCloseDate: parsed.data.expectedCloseDate,
    });

    revalidatePath("/pipeline");
    return { ok: true, data: deal };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo actualizar la oportunidad.",
    };
  }
}

export async function moveDealStageAction(input: {
  dealId: string;
  stage: DealStage;
}): Promise<DealMutationResult<DealRow>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.DEALS_WRITE);

  const parsed = moveDealStageSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Datos inválidos para mover etapa." };
  }

  try {
    const deal = await moveDealStageRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      dealId: parsed.data.dealId,
      stage: parsed.data.stage,
    });

    revalidatePath("/pipeline");
    return { ok: true, data: deal };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo cambiar la etapa.",
    };
  }
}

export async function assignDealAgentAction(input: {
  dealId: string;
  assignedTo: string | null;
}): Promise<DealMutationResult<DealRow>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.DEALS_WRITE);

  const parsed = assignDealSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Agente u oportunidad inválidos." };
  }

  try {
    const deal = await assignDealAgentRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      dealId: parsed.data.dealId,
      assignedTo: parsed.data.assignedTo,
    });

    revalidatePath("/pipeline");
    return { ok: true, data: deal };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo asignar la oportunidad.",
    };
  }
}

export async function deleteDealAction(
  dealId: string
): Promise<DealMutationResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.DEALS_WRITE);

  const parsed = deleteDealSchema.safeParse({ dealId });
  if (!parsed.success) {
    return { ok: false, error: "Identificador de oportunidad inválido." };
  }

  try {
    await softDeleteDealRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      dealId: parsed.data.dealId,
    });

    revalidatePath("/pipeline");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo eliminar la oportunidad.",
    };
  }
}
