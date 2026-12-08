import { recordAuditLog } from "@/shared/audit";
import { createAdminSupabaseClient } from "@/shared/db/supabase-admin";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import {
  assertOrganizationReferences,
  isValidIsoCalendarDate,
} from "@/shared/db/tenant-guards";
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

  const [
    ordersRes,
    propertiesRes,
    contractsRes,
    contactsRes,
    membersRes,
    reviewsRes,
    financialEntriesRes,
  ] = await Promise.all([
    supabase
      .from("work_orders")
      .select("*")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .limit(250),
    supabase
      .from("properties")
      .select("id, title, code, address_line, neighborhood")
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
      .select(
        "id, user_id, member_type, specialty, rating_avg, rating_count, users!organization_members_user_id_fkey(id, full_name, phone)"
      )
      .eq("organization_id", organizationId)
      .eq("is_active", true),
    supabase
      .from("service_reviews")
      .select("work_order_id, score, comment, responded_at")
      .eq("organization_id", organizationId)
      .not("work_order_id", "is", null),
    supabase
      .from("financial_entries")
      .select("id, work_order_id, status")
      .eq("organization_id", organizationId)
      .not("work_order_id", "is", null)
      .neq("status", "canceled"),
  ]);

  if (ordersRes.error) {
    throw new Error(
      `Error al consultar órdenes de mantenimiento: ${ordersRes.error.message}`
    );
  }

  const propMap = new Map(
    (propertiesRes.data ?? []).map((p) => [
      p.id,
      {
        label: p.code ? `[${p.code}] ${p.title}` : p.title,
        address: p.address_line,
        neighborhood: p.neighborhood,
      },
    ])
  );
  const contactMap = new Map(
    (contactsRes.data ?? []).map((c) => [
      c.id,
      { name: c.full_name, phone: c.phone },
    ])
  );

  const memberMap = new Map<
    string,
    {
      label: string;
      rating: string;
      userId: string;
      phone: string | null;
      specialty: string | null;
    }
  >();
  for (const m of membersRes.data ?? []) {
    const u = Array.isArray(m.users) ? m.users[0] : m.users;
    const name = u?.full_name ?? "Miembro";
    memberMap.set(m.id, {
      label: name,
      userId: m.user_id,
      phone: u?.phone ?? null,
      specialty: m.specialty ?? null,
      rating:
        m.rating_count > 0 && m.rating_avg !== null
          ? `${Number(m.rating_avg).toFixed(1)}/10 (${m.rating_count})`
          : "Sin calificaciones",
    });
  }

  const reviewByWorkOrder = new Map<
    string,
    { score: number; comment: string | null; respondedAt: string | null }
  >();
  for (const rev of reviewsRes.data ?? []) {
    if (rev.work_order_id) {
      reviewByWorkOrder.set(rev.work_order_id, {
        score: rev.score,
        comment: rev.comment,
        respondedAt: rev.responded_at,
      });
    }
  }

  const entryByWorkOrder = new Map<string, { id: string; status: string }>();
  for (const entry of financialEntriesRes.data ?? []) {
    if (entry.work_order_id && !entryByWorkOrder.has(entry.work_order_id)) {
      entryByWorkOrder.set(entry.work_order_id, {
        id: entry.id,
        status: entry.status,
      });
    }
  }

  const workOrders: WorkOrderViewItem[] = (ordersRes.data ?? []).map((row) => {
    const review = reviewByWorkOrder.get(row.id);
    const prop = propMap.get(row.property_id);
    const reporter = row.reported_by_contact_id
      ? contactMap.get(row.reported_by_contact_id)
      : undefined;
    const assigned = row.assigned_member_id
      ? memberMap.get(row.assigned_member_id)
      : undefined;
    const linkedEntry = entryByWorkOrder.get(row.id);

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
      propertyTitle: prop?.label ?? "Propiedad",
      propertyAddress: prop?.address ?? null,
      propertyNeighborhood: prop?.neighborhood ?? null,
      contractId: row.contract_id,
      reportedByContactId: row.reported_by_contact_id,
      reportedByName: reporter?.name ?? null,
      reportedByPhone: reporter?.phone ?? null,
      assignedMemberId: row.assigned_member_id,
      assignedMemberUserId: assigned?.userId ?? null,
      assignedMemberName: assigned?.label ?? null,
      assignedMemberPhone: assigned?.phone ?? null,
      assignedMemberSpecialty: assigned?.specialty ?? null,
      settledInEntryId: row.settled_in_entry_id ?? null,
      financialEntryId: linkedEntry?.id ?? null,
      financialEntryStatus: linkedEntry?.status ?? null,
      reviewScore: review?.score ?? null,
      reviewComment: review?.comment ?? null,
      reviewRespondedAt: review?.respondedAt ?? null,
      createdAt: row.created_at,
    };
  });

  return {
    workOrders,
    properties: (propertiesRes.data ?? []).map((p) => ({
      id: p.id,
      label: p.code ? `[${p.code}] ${p.title}` : p.title,
      secondary: p.address_line,
    })),
    contracts: (contractsRes.data ?? []).map((c) => ({
      id: c.id,
      label: `Contrato — ${propMap.get(c.property_id)?.label ?? c.property_id.slice(0, 8)}`,
    })),
    contacts: (contactsRes.data ?? []).map((c) => ({
      id: c.id,
      label: c.full_name,
      secondary: c.phone,
    })),
    members: Array.from(memberMap.entries()).map(([id, m]) => ({
      id,
      label: m.label,
      secondary: m.specialty ? `${m.specialty} · ${m.rating}` : m.rating,
      userId: m.userId,
      phone: m.phone,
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

  await assertOrganizationReferences(supabase, params.organizationId, {
    propertyId: params.propertyId,
    contractId: params.contractId ?? null,
    contactIds: [params.reportedByContactId ?? null],
    assignedMemberId: params.assignedMemberId ?? null,
  });

  let scheduledForUtc: string | null = null;
  if (params.scheduledFor) {
    const trimmed = params.scheduledFor.trim();
    const localMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
    if (localMatch && !/[zZ]|[+-]\d{2}:\d{2}$/.test(trimmed)) {
      if (!isValidIsoCalendarDate(localMatch[1])) {
        throw new Error("La fecha programada no existe en el calendario.");
      }
      scheduledForUtc = localDateTimeToUtcIso(
        localMatch[1],
        localMatch[2],
        params.timezone
      );
    } else {
      const parsed = new Date(trimmed);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error("La fecha programada tiene un formato inválido.");
      }
      scheduledForUtc = parsed.toISOString();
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
  estimatedCost?: number;
  actualCost?: number;
  assignedMemberId?: string;
  chargedTo?: WorkOrderChargedTo;
  timezone: string;
}): Promise<void> {
  const supabase = await createServerSupabaseClient();

  if (params.assignedMemberId) {
    await assertOrganizationReferences(supabase, params.organizationId, {
      assignedMemberId: params.assignedMemberId,
    });
  }

  const { data: order, error: updateErr } = await supabase
    .from("work_orders")
    .update({
      status: params.status,
      ...(params.status === "completed"
        ? { completed_at: new Date().toISOString() }
        : {}),
      ...(params.estimatedCost !== undefined
        ? { estimated_cost: params.estimatedCost }
        : {}),
      ...(params.actualCost !== undefined
        ? { actual_cost: params.actualCost }
        : {}),
      ...(params.assignedMemberId !== undefined
        ? { assigned_member_id: params.assignedMemberId }
        : {}),
      ...(params.chargedTo !== undefined
        ? { charged_to: params.chargedTo }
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
      .neq("status", "canceled")
      .limit(1)
      .maybeSingle();

    if (!existingEntry) {
      const todayMonth = getOrgPeriodMonthDate(params.timezone);
      const { error: finErr } = await supabase.from("financial_entries").insert({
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

      if (finErr) {
        throw new Error(
          `Orden completada, pero falló la sincronización del gasto en Facturación: ${finErr.message}`
        );
      }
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

  await assertOrganizationReferences(supabase, params.organizationId, {
    workOrderId: params.workOrderId,
    assignedMemberId: params.memberId,
    contactIds: [params.contactId ?? null],
  });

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

  // `organization_members` restringe UPDATE por RLS a `team:manage`; actualizamos
  // exclusivamente las métricas agregadas de reputación usando `service_role` acotado al tenant.
  const admin = createAdminSupabaseClient();
  const { error: ratingUpdateErr } = await admin
    .from("organization_members")
    .update({
      rating_avg: avg,
      rating_count: count,
    })
    .eq("id", params.memberId)
    .eq("organization_id", params.organizationId);

  if (ratingUpdateErr) {
    throw new Error(
      `Calificación guardada pero no se pudo actualizar el promedio del técnico: ${ratingUpdateErr.message}`
    );
  }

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
