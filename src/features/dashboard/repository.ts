import { recordAuditLog } from "@/shared/audit";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import { assertOrganizationReferences } from "@/shared/db/tenant-guards";
import {
  normalizeCurrency,
  type Currency,
  type DailyScheduleItemRow,
  type TaskPriority,
  type TaskRow,
} from "@/shared/db/types";
import {
  getOrgCurrentMonthIso,
  getOrgPeriodMonthDate,
  resolveOrganizationTimezone,
} from "@/shared/lib/dates";
import {
  computeCollectionProgress,
  sortDailyScheduleItems,
  sortTasksByPriority,
  type DashboardMetrics,
} from "./domain";

export interface DashboardEntityOption {
  id: string;
  label: string;
}

export interface DashboardReferenceCatalog {
  properties: DashboardEntityOption[];
  contacts: DashboardEntityOption[];
  deals: DashboardEntityOption[];
  members: DashboardEntityOption[];
}

export async function getDashboardReferenceCatalog(
  organizationId: string
): Promise<DashboardReferenceCatalog> {
  const supabase = await createServerSupabaseClient();

  const [propsRes, contactsRes, dealsRes, membersRes] = await Promise.all([
    supabase
      .from("properties")
      .select("id, title, code")
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("contacts")
      .select("id, full_name")
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .order("full_name", { ascending: true })
      .limit(100),
    supabase
      .from("deals")
      .select("id, title")
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("organization_members")
      .select("user_id, users!organization_members_user_id_fkey(id, full_name)")
      .eq("organization_id", organizationId)
      .eq("is_active", true),
  ]);

  const members: DashboardEntityOption[] = [];
  for (const m of membersRes.data ?? []) {
    const u = Array.isArray(m.users) ? m.users[0] : m.users;
    if (u) {
      members.push({ id: u.id, label: u.full_name });
    }
  }

  return {
    properties: (propsRes.data ?? []).map((p) => ({
      id: p.id,
      label: p.code ? `[${p.code}] ${p.title}` : p.title,
    })),
    contacts: (contactsRes.data ?? []).map((c) => ({
      id: c.id,
      label: c.full_name,
    })),
    deals: (dealsRes.data ?? []).map((d) => ({
      id: d.id,
      label: d.title,
    })),
    members,
  };
}

/**
 * Servicio server-side real de KPIs del Dashboard conectados a PostgreSQL (`contracts` + `financial_entries`).
 * Nunca mezcla USD y ARS ni inventa tipos de cambio: prioriza la moneda por defecto (o la única con contratos)
 * y expone el desglose de moneda secundaria si la inmobiliaria administra contratos en ambas divisas.
 */
export async function getDashboardMetrics(
  orgId: string,
  fallbackCurrency: Currency = "USD",
  timezone?: string
): Promise<DashboardMetrics> {
  const supabase = await createServerSupabaseClient();

  const orgRes = await supabase
    .from("organizations")
    .select("id, default_currency, default_region, timezone")
    .eq("id", orgId)
    .maybeSingle();

  const resolvedTimezone = resolveOrganizationTimezone(
    timezone ?? orgRes.data?.timezone,
    orgRes.data?.default_region === "US" ? "US" : "AR"
  );
  const currentMonthIso = getOrgCurrentMonthIso(resolvedTimezone);
  const currentPeriodDate = getOrgPeriodMonthDate(resolvedTimezone);

  const [contractsRes, rentEntriesRes] = await Promise.all([
    supabase
      .from("contracts")
      .select("id, property_id, monthly_rent, currency")
      .eq("organization_id", orgId)
      .in("status", ["active", "expiring"])
      .is("deleted_at", null),
    supabase
      .from("financial_entries")
      .select("id, contract_id, property_id, amount, currency")
      .eq("organization_id", orgId)
      .eq("entry_type", "rent_income")
      .eq("status", "paid")
      .eq("period_month", currentPeriodDate),
  ]);

  if (contractsRes.error) {
    throw new Error(
      `Error al consultar contratos vigentes: ${contractsRes.error.message}`
    );
  }
  if (rentEntriesRes.error) {
    throw new Error(
      `Error al consultar cobros del mes: ${rentEntriesRes.error.message}`
    );
  }

  const preferredCurrency: Currency = orgRes.data?.default_currency
    ? normalizeCurrency(orgRes.data.default_currency)
    : fallbackCurrency;

  const activeContracts = contractsRes.data ?? [];
  const paidEntries = rentEntriesRes.data ?? [];

  const rentedPropertyIds = new Set<string>();
  const expectedCentsByCurrency: Record<Currency, number> = { USD: 0, ARS: 0 };

  for (const contract of activeContracts) {
    rentedPropertyIds.add(contract.property_id);
    const cur = normalizeCurrency(contract.currency);
    expectedCentsByCurrency[cur] += Math.round(
      Number(contract.monthly_rent ?? 0) * 100
    );
  }

  const paidPropertyIds = new Set<string>();
  const collectedCentsByCurrency: Record<Currency, number> = { USD: 0, ARS: 0 };

  for (const entry of paidEntries) {
    if (entry.property_id && rentedPropertyIds.has(entry.property_id)) {
      paidPropertyIds.add(entry.property_id);
    } else if (entry.contract_id) {
      const matched = activeContracts.find((c) => c.id === entry.contract_id);
      if (matched) paidPropertyIds.add(matched.property_id);
    }
    const cur = normalizeCurrency(entry.currency);
    collectedCentsByCurrency[cur] += Math.round(Number(entry.amount ?? 0) * 100);
  }

  const otherCurrency: Currency = preferredCurrency === "USD" ? "ARS" : "USD";
  const primaryCurrency: Currency =
    expectedCentsByCurrency[preferredCurrency] === 0 &&
    collectedCentsByCurrency[preferredCurrency] === 0 &&
    (expectedCentsByCurrency[otherCurrency] > 0 ||
      collectedCentsByCurrency[otherCurrency] > 0)
      ? otherCurrency
      : preferredCurrency;

  const secondaryCurrencyCandidate: Currency =
    primaryCurrency === "USD" ? "ARS" : "USD";
  const hasSecondary =
    expectedCentsByCurrency[secondaryCurrencyCandidate] > 0 ||
    collectedCentsByCurrency[secondaryCurrencyCandidate] > 0;

  const collectedAmount = collectedCentsByCurrency[primaryCurrency] / 100;
  const expectedMonthlyAmount = expectedCentsByCurrency[primaryCurrency] / 100;

  return {
    rentedPropertiesCount: rentedPropertyIds.size,
    paidPropertiesCount: paidPropertyIds.size,
    collectedAmount,
    expectedMonthlyAmount,
    collectionProgressPercent: computeCollectionProgress(
      collectedAmount,
      expectedMonthlyAmount
    ),
    currency: primaryCurrency,
    ...(hasSecondary
      ? {
          secondaryCurrency: secondaryCurrencyCandidate,
          secondaryCollectedAmount:
            collectedCentsByCurrency[secondaryCurrencyCandidate] / 100,
          secondaryExpectedAmount:
            expectedCentsByCurrency[secondaryCurrencyCandidate] / 100,
        }
      : {}),
    periodMonthLabel: currentMonthIso,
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
  assignedTo?: string;
  propertyId?: string;
  contactId?: string;
  dealId?: string;
}): Promise<TaskRow> {
  const supabase = await createServerSupabaseClient();

  await assertOrganizationReferences(supabase, params.organizationId, {
    assignedUserId: params.assignedTo ?? params.userId,
    propertyId: params.propertyId ?? null,
    contactIds: [params.contactId ?? null],
    dealId: params.dealId ?? null,
  });

  const { data, error } = await supabase
    .from("tasks")
    .insert({
      organization_id: params.organizationId,
      assigned_to: params.assignedTo ?? params.userId,
      created_by: params.userId,
      property_id: params.propertyId ?? null,
      contact_id: params.contactId ?? null,
      deal_id: params.dealId ?? null,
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
        assigned_to: data.assigned_to,
        property_id: data.property_id,
        contact_id: data.contact_id,
        deal_id: data.deal_id,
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
  relatedEntityType?: string;
  relatedEntityId?: string;
}): Promise<DailyScheduleItemRow> {
  const supabase = await createServerSupabaseClient();

  if (params.relatedEntityId && params.relatedEntityType) {
    const entityType = params.relatedEntityType;
    const entityId = params.relatedEntityId;
    await assertOrganizationReferences(supabase, params.organizationId, {
      propertyId: entityType === "property" ? entityId : null,
      contactIds: entityType === "contact" ? [entityId] : undefined,
      dealId: entityType === "deal" ? entityId : null,
      contractId: entityType === "contract" ? entityId : null,
      workOrderId: entityType === "work_order" ? entityId : null,
      conversationId: entityType === "conversation" ? entityId : null,
      calendarEventId: entityType === "calendar_event" ? entityId : null,
    });
  }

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
      related_entity_type: params.relatedEntityType ?? null,
      related_entity_id: params.relatedEntityId ?? null,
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
        related_entity_type: data.related_entity_type,
        related_entity_id: data.related_entity_id,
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
