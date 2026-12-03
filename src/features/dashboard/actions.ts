"use server";

import { revalidatePath } from "next/cache";
import { assertPermission, PERMISSIONS } from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import type { DailyScheduleItemRow, TaskRow } from "@/shared/db/types";
import { getOrgTodayIsoDate } from "@/shared/lib/dates";
import {
  completeDailyScheduleItem,
  completePendingTask,
  createBrokerDailyScheduleItem,
  createPendingTask,
} from "./repository";
import {
  completeDailyScheduleItemSchema,
  completeTaskSchema,
  createDailyScheduleItemSchema,
  createTaskSchema,
  type CreateDailyScheduleItemInput,
  type CreateTaskInput,
} from "./schema";

export interface DashboardMutationResult<T = void> {
  ok: boolean;
  data?: T;
  error?: string;
}

export async function createTaskAction(
  input: CreateTaskInput
): Promise<DashboardMutationResult<TaskRow>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.DASHBOARD_READ);

  const parsed = createTaskSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revisa los campos de la tarea.",
    };
  }

  try {
    const task = await createPendingTask({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      title: parsed.data.title,
      description: parsed.data.description,
      priority: parsed.data.priority,
      assignedTo: parsed.data.assignedTo,
      propertyId: parsed.data.propertyId,
      contactId: parsed.data.contactId,
      dealId: parsed.data.dealId,
    });

    revalidatePath("/");
    return { ok: true, data: task };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "No se pudo crear la tarea.",
    };
  }
}

export async function completeTaskAction(
  taskId: string
): Promise<DashboardMutationResult<TaskRow>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.DASHBOARD_READ);

  const parsed = completeTaskSchema.safeParse({ taskId });
  if (!parsed.success) {
    return { ok: false, error: "Identificador de tarea inválido." };
  }

  try {
    const task = await completePendingTask({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      taskId: parsed.data.taskId,
    });

    revalidatePath("/");
    return { ok: true, data: task };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo marcar la tarea como completada.",
    };
  }
}

export async function createDailyScheduleItemAction(
  input: CreateDailyScheduleItemInput
): Promise<DashboardMutationResult<DailyScheduleItemRow>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.DASHBOARD_READ);

  const parsed = createDailyScheduleItemSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        "Revisa los datos de la actividad diaria.",
    };
  }

  const formattedTime = parsed.data.scheduledTime
    ? `${parsed.data.scheduledTime}:00`
    : null;

  try {
    const item = await createBrokerDailyScheduleItem({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      title: parsed.data.title,
      scheduledDate: getOrgTodayIsoDate(ctx.organization.timezone),
      scheduledTime: formattedTime,
      relatedEntityType: parsed.data.relatedEntityType,
      relatedEntityId: parsed.data.relatedEntityId,
    });

    revalidatePath("/");
    return { ok: true, data: item };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo añadir la actividad al cronograma.",
    };
  }
}

export async function completeDailyScheduleItemAction(
  itemId: string
): Promise<DashboardMutationResult<DailyScheduleItemRow>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.DASHBOARD_READ);

  const parsed = completeDailyScheduleItemSchema.safeParse({ itemId });
  if (!parsed.success) {
    return { ok: false, error: "Identificador de cronograma inválido." };
  }

  try {
    const item = await completeDailyScheduleItem({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      itemId: parsed.data.itemId,
    });

    revalidatePath("/");
    return { ok: true, data: item };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo completar la actividad del cronograma.",
    };
  }
}
