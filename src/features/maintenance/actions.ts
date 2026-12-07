"use server";

import { revalidatePath } from "next/cache";
import { assertPermission, PERMISSIONS } from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import type { WorkOrderStatus } from "./domain";
import {
  createServiceReviewRecord,
  createWorkOrderRecord,
  updateWorkOrderStatusRecord,
} from "./repository";
import {
  createServiceReviewSchema,
  createWorkOrderSchema,
  updateWorkOrderStatusSchema,
  type CreateServiceReviewInput,
  type CreateWorkOrderInput,
} from "./schema";

export interface MaintenanceMutationResult {
  ok: boolean;
  error?: string;
}

export async function createWorkOrderAction(
  input: CreateWorkOrderInput
): Promise<MaintenanceMutationResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.MAINTENANCE_WRITE);

  const parsed = createWorkOrderSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        "Revisa los datos de la orden de mantenimiento.",
    };
  }

  try {
    await createWorkOrderRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      propertyId: parsed.data.propertyId,
      contractId: parsed.data.contractId,
      reportedByContactId: parsed.data.reportedByContactId,
      assignedMemberId: parsed.data.assignedMemberId,
      title: parsed.data.title,
      description: parsed.data.description,
      category: parsed.data.category,
      priority: parsed.data.priority,
      scheduledFor: parsed.data.scheduledFor || undefined,
      estimatedCost: parsed.data.estimatedCost,
      currency: parsed.data.currency,
      chargedTo: parsed.data.chargedTo,
      timezone: ctx.organization.timezone,
    });

    revalidatePath("/maintenance");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo crear la orden de mantenimiento.",
    };
  }
}

export async function updateWorkOrderStatusAction(input: {
  workOrderId: string;
  status: WorkOrderStatus;
  estimatedCost?: number | string;
  actualCost?: number | string;
  assignedMemberId?: string;
  chargedTo?: "owner" | "tenant" | "agency";
}): Promise<MaintenanceMutationResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.MAINTENANCE_WRITE);

  const parsed = updateWorkOrderStatusSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Datos inválidos.",
    };
  }

  try {
    await updateWorkOrderStatusRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      workOrderId: parsed.data.workOrderId,
      status: parsed.data.status,
      estimatedCost: parsed.data.estimatedCost,
      actualCost: parsed.data.actualCost,
      assignedMemberId: parsed.data.assignedMemberId,
      chargedTo: parsed.data.chargedTo,
      timezone: ctx.organization.timezone,
    });

    revalidatePath("/maintenance");
    revalidatePath("/billing");
    revalidatePath("/leases");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo actualizar la orden.",
    };
  }
}

export async function createServiceReviewAction(
  input: CreateServiceReviewInput
): Promise<MaintenanceMutationResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.MAINTENANCE_WRITE);

  const parsed = createServiceReviewSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        "Indica una calificación válida del 1 al 10.",
    };
  }

  try {
    await createServiceReviewRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      workOrderId: parsed.data.workOrderId,
      memberId: parsed.data.memberId,
      contactId: parsed.data.contactId,
      score: parsed.data.score,
      comment: parsed.data.comment,
      sourceChannel: parsed.data.sourceChannel,
    });

    revalidatePath("/maintenance");
    revalidatePath("/team");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo registrar la calificación.",
    };
  }
}
