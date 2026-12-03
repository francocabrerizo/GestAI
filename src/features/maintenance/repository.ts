import { recordAuditLog } from "@/shared/audit";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import { normalizeCurrency, type Currency } from "@/shared/db/types";
import {
  getOrgPeriodMonthDate,
  localDateTimeToUtcIso,
} from "@/shared/lib/dates";
import type {
  MaintenanceWorkspaceData,
  WorkOrderCategory,
  WorkOrderChargedTo,
  WorkOrderPriority,
  WorkOrderStatus,
  WorkOrderViewItem,
} from "./domain";

export async function getMaintenanceWorkspaceData(params: {
  organizationId: string;
  defaultCurrency: Currency;
  canWrite: boolean;
  timezone: string;
}): Promise<MaintenanceWorkspaceData> {
  const { organizationId, defaultCurrency } = params;
  const supabase = await createServerSupabaseClient();

  const [ordersRes, propertiesRes, contractsRes, contactsRes, membersRes, reviewsRes] =
    await Promise.all([
      supabase
        .from("work_orders")
        .select("*")
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false })
        .limit(200),
      supabase
        .from("properties")
        .select("id, title, code")
        .eq("organization_id", organizationId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false }),
      supabase
        .from("contracts")
        .select("id, property_id, status")
        .eq("organization_id", organizationId)
        .is("deleted_at", null)
        .in("status", ["active", "expiring"]),
      supabase
        .from("contacts")
        .select("id, full_name, phone")
        .eq("organization_id", organizationId)
        .is("deleted_at", null)
        .order("full_name", { ascending: true }),
      supabase
        .from("organization_members")
        .select("id, member_type, rating_avg, rating_count, users(full_name)")
        .eq("organization_id", organizationId)
        .eq("is_active", true),
      supabase
        .from("service_reviews")
        .select("work_order_id, score, comment")
        .eq("organization_id", organizationId)
        .not("work_order_id", "is", null),
    ]);

  if (ordersRes.error) {
    throw new Error(
      `Error al consultar órdenes de mantenimiento: ${ordersRes.error.message}`
    );
  }

  const propMap = new Map(
    (propertiesRes.data ?? []).map((p) => [
      p.id,
      p.code ? `[${p.code}] ${p.title}` : p.title,
    ])
  );
  const contactMap = new Map(
    (contactsRes.data ?? []).map((c) => [c.id, c.full_name])
  );

  const memberMap = new Map<string, { label: string; rating: string }>();
  for (const m of membersRes.data ?? []) {
    const u = Array.isArray(m.users) ? m.users[0] : m.users;
    const name = u?.full_name ?? "Miembro";
    memberMap.set(m.id, {
      label: name,
      rating:
        m.rating_count > 0 && m.rating_avg !== null
          ? `${Number(m.rating_avg).toFixed(1)}/10 (${m.rating_count})`
          : "Sin calificaciones",
    });
  }

  const reviewByWorkOrder = new Map<
    string,
    { score: number; comment: string | null }
  >();
  for (const rev of reviewsRes.data ?? []) {
    if (rev.work_order_id) {
      reviewByWorkOrder.set(rev.work_order_id, {
        score: rev.score,
        comment: rev.comment,
      });
    }
  }

  const workOrders: WorkOrderViewItem[] = (ordersRes.data ?? []).map((row) => {
    const review = reviewByWorkOrder.get(row.id);
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      category: row.category as WorkOrderCategory,
      priority: row.priority as WorkOrderPriority,
      status: row.status as WorkOrderStatus,
      scheduledFor: row.scheduled_for,
      completedAt: row.completed_at,
      estimatedCost:
        row.estimated_cost !== null ? Number(row.estimated_cost) : null,
      actualCost: row.actual_cost !== null ? Number(row.actual_cost) : null,
      currency: normalizeCurrency(row.currency),
      chargedTo: row.charged_to as WorkOrderChargedTo,
      propertyId: row.property_id,
      propertyTitle: propMap.get(row.property_id) ?? "Propiedad",
      contractId: row.contract_id,
      reportedByContactId: row.reported_by_contact_id,
      reportedByName: row.reported_by_contact_id
        ? contactMap.get(row.reported_by_contact_id) ?? null
        : null,
      assignedMemberId: row.assigned_member_id,
      assignedMemberName: row.assigned_member_id
        ? memberMap.get(row.assigned_member_id)?.label ?? null
        : null,
      reviewScore: review?.score ?? null,
      reviewComment: review?.comment ?? null,
      createdAt: row.created_at,
    };
  });

  return {
    workOrders,
    properties: (propertiesRes.data ?? []).map((p) => ({
      id: p.id,
      label: p.code ? `[${p.code}] ${p.title}` : p.title,
    })),
    contracts: (contractsRes.data ?? []).map((c) => ({
      id: c.id,
      label: `Contrato — ${propMap.get(c.property_id) ?? c.property_id.slice(0, 8)}`,
    })),
    contacts: (contactsRes.data ?? []).map((c) => ({
      id: c.id,
      label: c.full_name,
      secondary: c.phone,
    })),
    members: Array.from(memberMap.entries()).map(([id, m]) => ({
      id,
      label: m.label,
      secondary: m.rating,
    })),
    defaultCurrency,
    canWrite: params.canWrite,
    organizationTimezone: params.timezone,
  };
}

export async function createWorkOrderRecord(params: {
  organizationId: string;
  actorUserId: string;
  propertyId: string;
  contractId?: string;
  reportedByContactId?: string;
  assignedMemberId?: string;
  title: string;
  description?: string;
  category: WorkOrderCategory;
  priority: WorkOrderPriority;
  scheduledFor?: string;
  estimatedCost?: number;
  currency: Currency;
  chargedTo: WorkOrderChargedTo;
  timezone: string;
}): Promise<string> {
  const supabase = await createServerSupabaseClient();

  let scheduledForUtc: string | null = null;
  if (params.scheduledFor) {
    const trimmed = params.scheduledFor.trim();
    const localMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
    if (localMatch && !/[zZ]|[+-]\d{2}:\d{2}$/.test(trimmed)) {
      scheduledForUtc = localDateTimeToUtcIso(
        localMatch[1],
        localMatch[2],
        params.timezone
      );
    } else {
      scheduledForUtc = new Date(trimmed).toISOString();
    }
  }

  const { data, error } = await supabase
    .from("work_orders")
    .insert({
      organization_id: params.organizationId,
      property_id: params.propertyId,
      contract_id: params.contractId ?? null,
      reported_by_contact_id: params.reportedByContactId ?? null,
      assigned_member_id: params.assignedMemberId ?? null,
      title: params.title,
      description: params.description?.trim() || null,
      category: params.category,
      priority: params.priority,
      status: scheduledForUtc ? "scheduled" : "open",
      scheduled_for: scheduledForUtc,
      estimated_cost:
        params.estimatedCost !== undefined ? params.estimatedCost : null,
      currency: params.currency,
      charged_to: params.chargedTo,
      created_by: params.actorUserId,
    })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo crear la orden de mantenimiento: ${error?.message ?? "error"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "work_order.created",
      entityType: "work_order",
      entityId: data.id,
      metadata: {
        title: params.title,
        category: params.category,
        priority: params.priority,
        charged_to: params.chargedTo,
      },
    },
    supabase
  );

  return data.id;
}

export async function updateWorkOrderStatusRecord(params: {
  organizationId: string;
  actorUserId: string;
  workOrderId: string;
  status: WorkOrderStatus;
  actualCost?: number;
  assignedMemberId?: string;
  timezone: string;
}): Promise<void> {
  const supabase = await createServerSupabaseClient();

  const { data: order, error: updateErr } = await supabase
    .from("work_orders")
    .update({
      status: params.status,
      ...(params.status === "completed"
        ? { completed_at: new Date().toISOString() }
        : {}),
      ...(params.actualCost !== undefined
        ? { actual_cost: params.actualCost }
        : {}),
      ...(params.assignedMemberId !== undefined
        ? { assigned_member_id: params.assignedMemberId }
        : {}),
    })
    .eq("id", params.workOrderId)
    .eq("organization_id", params.organizationId)
    .select("*")
    .single();

  if (updateErr || !order) {
    throw new Error(
      `No se pudo actualizar la orden de mantenimiento: ${
        updateErr?.message ?? "no encontrada"
      }`
    );
  }

  // Sincronización automática con `financial_entries` al completar con costo real > 0
  const effectiveCost =
    order.actual_cost !== null
      ? Number(order.actual_cost)
      : order.estimated_cost !== null
        ? Number(order.estimated_cost)
        : 0;

  if (params.status === "completed" && effectiveCost > 0) {
    const { data: existingEntry } = await supabase
      .from("financial_entries")
      .select("id")
      .eq("organization_id", params.organizationId)
      .eq("work_order_id", order.id)
      .maybeSingle();

    if (!existingEntry) {
      const todayMonth = getOrgPeriodMonthDate(params.timezone);
      await supabase.from("financial_entries").insert({
        organization_id: params.organizationId,
        work_order_id: order.id,
        property_id: order.property_id,
        contract_id: order.contract_id,
        contact_id: order.reported_by_contact_id,
        entry_type: "maintenance_expense",
        direction: "outflow",
        status: "pending",
        period_month: todayMonth,
        amount: effectiveCost,
        net_amount: effectiveCost,
        currency: normalizeCurrency(order.currency),
        description: `Mantenimiento (${order.charged_to}): ${order.title}`,
        created_by: params.actorUserId,
      });
    }
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "work_order.status_updated",
      entityType: "work_order",
      entityId: order.id,
      metadata: {
        status: params.status,
        actual_cost: effectiveCost,
      },
    },
    supabase
  );
}

/**
 * Registra calificación post-visita 1 al 10 en `service_reviews` y recalcula
 * inmediatamente `organization_members.rating_avg` y `rating_count` para que
 * se refleje en *Mi equipo* (`/team` -> Gestionar).
 */
export async function createServiceReviewRecord(params: {
  organizationId: string;
  actorUserId: string;
  workOrderId: string;
  memberId: string;
  contactId?: string;
  score: number;
  comment?: string;
  sourceChannel: "whatsapp" | "manual";
}): Promise<void> {
  const supabase = await createServerSupabaseClient();

  const { data: review, error: insertErr } = await supabase
    .from("service_reviews")
    .insert({
      organization_id: params.organizationId,
      member_id: params.memberId,
      work_order_id: params.workOrderId,
      contact_id: params.contactId ?? null,
      score: params.score,
      comment: params.comment?.trim() || null,
      source_channel: params.sourceChannel,
    })
    .select("id")
    .single();

  if (insertErr || !review) {
    throw new Error(
      `No se pudo guardar la calificación: ${insertErr?.message ?? "error"}`
    );
  }

  const { data: allReviews } = await supabase
    .from("service_reviews")
    .select("score")
    .eq("organization_id", params.organizationId)
    .eq("member_id", params.memberId);

  const count = allReviews?.length ?? 1;
  const sum = (allReviews ?? []).reduce((acc, row) => acc + Number(row.score), 0);
  const avg = Math.round((sum / Math.max(count, 1)) * 100) / 100;

  await supabase
    .from("organization_members")
    .update({
      rating_avg: avg,
      rating_count: count,
    })
    .eq("id", params.memberId)
    .eq("organization_id", params.organizationId);

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "service_review.created",
      entityType: "service_review",
      entityId: review.id,
      metadata: {
        member_id: params.memberId,
        work_order_id: params.workOrderId,
        score: params.score,
        new_rating_avg: avg,
        new_rating_count: count,
      },
    },
    supabase
  );
}
