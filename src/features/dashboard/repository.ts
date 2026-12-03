import { recordAuditLog } from "@/shared/audit";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import {
  normalizeCurrency,
  type Currency,
  type DailyScheduleItemRow,
  type TaskPriority,
  type TaskRow,
} from "@/shared/db/types";
import {
  computeCollectionProgress,
  sortDailyScheduleItems,
  sortTasksByPriority,
  type DashboardMetrics,
} from "./domain";

/**
 * Servicio server-side real de métricas del Dashboard.
 * En Slice 0 valida el tenant en PostgreSQL y devuelve la estructura real
 * inicializada en 0 hasta conectar las tablas `properties` y `leases` en Slice 1.
 */
export async function getDashboardMetrics(
  orgId: string,
  fallbackCurrency: Currency = "USD"
): Promise<DashboardMetrics> {
  const supabase = await createServerSupabaseClient();

  const { data: org } = await supabase
    .from("organizations")
    .select("id, default_currency")
    .eq("id", orgId)
    .maybeSingle();

  const currency: Currency = org?.default_currency
    ? normalizeCurrency(org.default_currency)
    : fallbackCurrency;
  const rentedPropertiesCount = 0;
  const paidPropertiesCount = 0;
  const collectedAmount = 0;
  const expectedMonthlyAmount = 0;

  return {
    rentedPropertiesCount,
    paidPropertiesCount,
    collectedAmount,
    expectedMonthlyAmount,
    collectionProgressPercent: computeCollectionProgress(
      collectedAmount,
      expectedMonthlyAmount
    ),
    currency,
  };
}

export async function listPendingTasks(
  organizationId: string
): Promise<TaskRow[]> {
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase
    .from("tasks")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("status", "pending")
    .order("created_at", { ascending: false });

  if (error) {
    throw new Error(`Error al consultar tareas pendientes: ${error.message}`);
  }

  return sortTasksByPriority(data ?? []);
}

export async function createPendingTask(params: {
  organizationId: string;
  userId: string;
  title: string;
  description?: string;
  priority: TaskPriority;
}): Promise<TaskRow> {
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase
    .from("tasks")
    .insert({
      organization_id: params.organizationId,
      assigned_to: params.userId,
      title: params.title,
      description: params.description?.trim() || null,
      priority: params.priority,
      status: "pending",
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo crear la tarea: ${error?.message ?? "sin respuesta"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.userId,
      action: "task.created",
      entityType: "task",
      entityId: data.id,
      metadata: {
        title: data.title,
        priority: data.priority,
      },
    },
    supabase
  );

  return data;
}

export async function completePendingTask(params: {
  organizationId: string;
  userId: string;
  taskId: string;
}): Promise<TaskRow> {
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase
    .from("tasks")
    .update({
      status: "completed",
      completed_at: new Date().toISOString(),
    })
    .eq("id", params.taskId)
    .eq("organization_id", params.organizationId)
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo completar la tarea: ${error?.message ?? "no encontrada"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.userId,
      action: "task.completed",
      entityType: "task",
      entityId: data.id,
      metadata: {
        title: data.title,
        priority: data.priority,
      },
    },
    supabase
  );

  return data;
}

export async function listTodayDailyScheduleItems(
  organizationId: string,
  scheduledDate: string
): Promise<DailyScheduleItemRow[]> {
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase
    .from("daily_schedule_items")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("scheduled_date", scheduledDate)
    .eq("status", "pending")
    .order("scheduled_time", { ascending: true, nullsFirst: false })
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(
      `Error al consultar el cronograma diario: ${error.message}`
    );
  }

  return sortDailyScheduleItems(data ?? []);
}

export async function createBrokerDailyScheduleItem(params: {
  organizationId: string;
  userId: string;
  title: string;
  scheduledDate: string;
  scheduledTime: string | null;
}): Promise<DailyScheduleItemRow> {
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase
    .from("daily_schedule_items")
    .insert({
      organization_id: params.organizationId,
      assigned_to: params.userId,
      title: params.title,
      source: "broker",
      scheduled_date: params.scheduledDate,
      scheduled_time: params.scheduledTime,
      status: "pending",
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo añadir al cronograma diario: ${error?.message ?? "sin datos"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.userId,
      action: "daily_schedule_item.created",
      entityType: "daily_schedule_item",
      entityId: data.id,
      metadata: {
        title: data.title,
        source: data.source,
        scheduled_date: data.scheduled_date,
        scheduled_time: data.scheduled_time,
      },
    },
    supabase
  );

  return data;
}

export async function completeDailyScheduleItem(params: {
  organizationId: string;
  userId: string;
  itemId: string;
}): Promise<DailyScheduleItemRow> {
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase
    .from("daily_schedule_items")
    .update({
      status: "completed",
      completed_at: new Date().toISOString(),
    })
    .eq("id", params.itemId)
    .eq("organization_id", params.organizationId)
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo completar el ítem del cronograma: ${
        error?.message ?? "no encontrado"
      }`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.userId,
      action: "daily_schedule_item.completed",
      entityType: "daily_schedule_item",
      entityId: data.id,
      metadata: {
        title: data.title,
        source: data.source,
        scheduled_date: data.scheduled_date,
        scheduled_time: data.scheduled_time,
      },
    },
    supabase
  );

  return data;
}
