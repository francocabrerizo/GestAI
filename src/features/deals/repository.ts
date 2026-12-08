import { recordAuditLog } from "@/shared/audit";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import { assertOrganizationReferences } from "@/shared/db/tenant-guards";
import {
  normalizeCurrency,
  type Currency,
  type DealRow,
  type DealStage,
} from "@/shared/db/types";
import { getOrgTodayIsoDate } from "@/shared/lib/dates";
import {
  normalizeDealStage,
  normalizeDealStatus,
  type DealCardItem,
  type DealStatus,
  type PipelineWorkspaceData,
} from "./domain";

export async function getPipelineWorkspaceData(params: {
  organizationId: string;
  defaultCurrency: Currency;
  timezone: string;
  canWrite: boolean;
}): Promise<PipelineWorkspaceData> {
  const { organizationId, defaultCurrency, timezone, canWrite } = params;
  const supabase = await createServerSupabaseClient();

  const [dealsRes, contactsRes, propertiesRes, membersRes, conversationsRes] =
    await Promise.all([
      supabase
        .from("deals")
        .select("*")
        .eq("organization_id", organizationId)
        .is("deleted_at", null)
        .order("stage_changed_at", { ascending: false })
        .order("created_at", { ascending: false }),
      supabase
        .from("contacts")
        .select("id, full_name, phone, email")
        .eq("organization_id", organizationId)
        .is("deleted_at", null)
        .order("full_name", { ascending: true }),
      supabase
        .from("properties")
        .select("id, title, code, assigned_agent_id, operation_type")
        .eq("organization_id", organizationId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false }),
      supabase
        .from("organization_members")
        .select(
          "user_id, member_type, is_active, users!organization_members_user_id_fkey(id, full_name, email)"
        )
        .eq("organization_id", organizationId)
        .eq("is_active", true),
      supabase
        .from("conversations")
        .select("id, contact_id, deal_id, last_message_at")
        .eq("organization_id", organizationId)
        .order("last_message_at", { ascending: false, nullsFirst: false }),
    ]);

  if (dealsRes.error) {
    throw new Error(`Error al cargar el embudo: ${dealsRes.error.message}`);
  }

  const contactMap = new Map<
    string,
    { id: string; fullName: string; phone: string | null; email: string | null }
  >();
  for (const row of contactsRes.data ?? []) {
    contactMap.set(row.id, {
      id: row.id,
      fullName: row.full_name,
      phone: row.phone,
      email: row.email,
    });
  }

  const propertyMap = new Map<
    string,
    {
      id: string;
      title: string;
      code: string | null;
      assignedAgentId: string | null;
    }
  >();
  for (const row of propertiesRes.data ?? []) {
    propertyMap.set(row.id, {
      id: row.id,
      title: row.title,
      code: row.code,
      assignedAgentId: row.assigned_agent_id,
    });
  }

  const agentMap = new Map<string, { id: string; fullName: string; email: string }>();
  for (const member of membersRes.data ?? []) {
    const userObj = Array.isArray(member.users) ? member.users[0] : member.users;
    if (userObj) {
      agentMap.set(userObj.id, {
        id: userObj.id,
        fullName: userObj.full_name,
        email: userObj.email,
      });
    }
  }

  const conversationByDeal = new Map<string, string>();
  const conversationByContact = new Map<string, string>();
  for (const conv of conversationsRes.data ?? []) {
    if (conv.deal_id && !conversationByDeal.has(conv.deal_id)) {
      conversationByDeal.set(conv.deal_id, conv.id);
    }
    if (conv.contact_id && !conversationByContact.has(conv.contact_id)) {
      conversationByContact.set(conv.contact_id, conv.id);
    }
  }

  const deals: DealCardItem[] = (dealsRes.data ?? []).map((row) => {
    const contact = row.contact_id ? contactMap.get(row.contact_id) : undefined;
    const property = row.property_id
      ? propertyMap.get(row.property_id)
      : undefined;
    const agent = row.assigned_to ? agentMap.get(row.assigned_to) : undefined;
    const conversationId =
      conversationByDeal.get(row.id) ??
      (row.contact_id ? conversationByContact.get(row.contact_id) ?? null : null);

    return {
      id: row.id,
      title: row.title,
      stage: normalizeDealStage(row.stage),
      status: normalizeDealStatus(row.status),
      estimatedValue:
        row.estimated_value !== null ? Number(row.estimated_value) : null,
      currency: normalizeCurrency(row.currency),
      nextStep: row.next_step,
      lastStatusNote: row.last_status_note,
      aiSummary: row.ai_summary,
      aiAnalyzedAt: row.ai_analyzed_at,
      stageChangedAt: row.stage_changed_at,
      expectedCloseDate: row.expected_close_date,
      createdAt: row.created_at,
      contactId: row.contact_id,
      contactName: contact?.fullName ?? null,
      contactPhone: contact?.phone ?? null,
      propertyId: row.property_id,
      propertyTitle: property?.title ?? null,
      propertyCode: property?.code ?? null,
      assignedTo: row.assigned_to,
      assignedAgentName: agent?.fullName ?? null,
      conversationId,
    };
  });

  return {
    deals,
    contacts: Array.from(contactMap.values()).map((c) => ({
      id: c.id,
      label: c.fullName,
      secondary: c.phone ?? c.email,
    })),
    properties: Array.from(propertyMap.values()).map((p) => ({
      id: p.id,
      label: p.code ? `[${p.code}] ${p.title}` : p.title,
      assignedAgentId: p.assignedAgentId,
    })),
    agents: Array.from(agentMap.values()).map((a) => ({
      id: a.id,
      label: a.fullName,
      secondary: a.email,
    })),
    defaultCurrency,
    organizationTimezone: timezone,
    todayIso: getOrgTodayIsoDate(timezone),
    canWrite,
  };
}

/**
 * Regla híbrida aprobada por el PO (`by_property_then_manual`):
 * Si se indica agente explícito, se usa; si no y hay propiedad con agente asignado,
 * hereda `properties.assigned_agent_id`; caso contrario queda sin asignar (`null`)
 * para derivación manual del broker.
 */
export async function resolveHybridLeadAssignee(
  organizationId: string,
  explicitAssignedTo?: string | null,
  propertyId?: string | null
): Promise<string | null> {
  if (explicitAssignedTo) {
    return explicitAssignedTo;
  }

  if (!propertyId) {
    return null;
  }

  const supabase = await createServerSupabaseClient();
  const { data: property } = await supabase
    .from("properties")
    .select("assigned_agent_id")
    .eq("id", propertyId)
    .eq("organization_id", organizationId)
    .is("deleted_at", null)
    .maybeSingle();

  return property?.assigned_agent_id ?? null;
}

export async function createDealRecord(params: {
  organizationId: string;
  actorUserId: string;
  title: string;
  contactId?: string;
  propertyId?: string;
  assignedTo?: string;
  stage: DealStage;
  status: DealStatus;
  estimatedValue?: number;
  currency: Currency;
  nextStep?: string;
  lastStatusNote?: string;
  aiSummary?: string;
  expectedCloseDate?: string;
}): Promise<DealRow> {
  const supabase = await createServerSupabaseClient();

  await assertOrganizationReferences(supabase, params.organizationId, {
    contactIds: [params.contactId ?? null],
    propertyId: params.propertyId ?? null,
    assignedUserId: params.assignedTo ?? null,
  });

  const resolvedAssignee = await resolveHybridLeadAssignee(
    params.organizationId,
    params.assignedTo ?? null,
    params.propertyId ?? null
  );

  const { data, error } = await supabase
    .from("deals")
    .insert({
      organization_id: params.organizationId,
      title: params.title,
      contact_id: params.contactId ?? null,
      property_id: params.propertyId ?? null,
      assigned_to: resolvedAssignee,
      stage: params.stage,
      status: params.status,
      estimated_value:
        params.estimatedValue !== undefined ? params.estimatedValue : null,
      currency: params.currency,
      next_step: params.nextStep?.trim() || null,
      last_status_note: params.lastStatusNote?.trim() || null,
      ai_summary: params.aiSummary?.trim() || null,
      ai_analyzed_at: params.aiSummary?.trim() ? new Date().toISOString() : null,
      expected_close_date: params.expectedCloseDate ?? null,
      stage_changed_at: new Date().toISOString(),
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo crear la oportunidad: ${error?.message ?? "sin respuesta"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "deal.created",
      entityType: "deal",
      entityId: data.id,
      metadata: {
        title: data.title,
        stage: data.stage,
        assigned_to: data.assigned_to,
        assignment_rule: params.assignedTo
          ? "explicit"
          : data.assigned_to
            ? "property_agent_auto"
            : "unassigned_queue",
      },
    },
    supabase
  );

  return data;
}

export async function updateDealRecord(params: {
  organizationId: string;
  actorUserId: string;
  dealId: string;
  title: string;
  contactId?: string;
  propertyId?: string;
  assignedTo?: string;
  clearAssignedTo?: boolean;
  stage: DealStage;
  status: DealStatus;
  estimatedValue?: number;
  currency: Currency;
  nextStep?: string;
  lastStatusNote?: string;
  aiSummary?: string;
  expectedCloseDate?: string;
}): Promise<DealRow> {
  const supabase = await createServerSupabaseClient();

  const { data: existing, error: fetchError } = await supabase
    .from("deals")
    .select("stage, assigned_to, ai_summary")
    .eq("id", params.dealId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .single();

  if (fetchError || !existing) {
    throw new Error("Oportunidad no encontrada en la organización.");
  }

  const nextAssignedTo = params.clearAssignedTo
    ? null
    : params.assignedTo !== undefined
      ? params.assignedTo
      : existing.assigned_to;

  await assertOrganizationReferences(supabase, params.organizationId, {
    contactIds: [params.contactId ?? null],
    propertyId: params.propertyId ?? null,
    assignedUserId: nextAssignedTo ?? null,
  });

  const trimmedSummary = params.aiSummary?.trim() || null;
  const summaryChanged = trimmedSummary !== existing.ai_summary;

  const { data, error } = await supabase
    .from("deals")
    .update({
      title: params.title,
      contact_id: params.contactId ?? null,
      property_id: params.propertyId ?? null,
      assigned_to: nextAssignedTo,
      stage: params.stage,
      status: params.status,
      estimated_value:
        params.estimatedValue !== undefined ? params.estimatedValue : null,
      currency: params.currency,
      next_step: params.nextStep?.trim() || null,
      last_status_note: params.lastStatusNote?.trim() || null,
      ai_summary: trimmedSummary,
      ...(summaryChanged && trimmedSummary
        ? { ai_analyzed_at: new Date().toISOString() }
        : {}),
      expected_close_date: params.expectedCloseDate ?? null,
      ...(existing.stage !== params.stage
        ? { stage_changed_at: new Date().toISOString() }
        : {}),
    })
    .eq("id", params.dealId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo actualizar la oportunidad: ${error?.message ?? "error"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "deal.updated",
      entityType: "deal",
      entityId: data.id,
      metadata: {
        title: data.title,
        previous_stage: existing.stage,
        stage: data.stage,
        status: data.status,
        assigned_to: data.assigned_to,
      },
    },
    supabase
  );

  return data;
}

export async function moveDealStageRecord(params: {
  organizationId: string;
  actorUserId: string;
  dealId: string;
  stage: DealStage;
}): Promise<DealRow> {
  const supabase = await createServerSupabaseClient();

  const { data: existing, error: fetchError } = await supabase
    .from("deals")
    .select("stage, title")
    .eq("id", params.dealId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .single();

  if (fetchError || !existing) {
    throw new Error("Oportunidad no encontrada.");
  }

  const { data, error } = await supabase
    .from("deals")
    .update({
      stage: params.stage,
      stage_changed_at: new Date().toISOString(),
      ...(params.stage === "closed" ? { status: "won" } : {}),
    })
    .eq("id", params.dealId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo mover la oportunidad de etapa: ${error?.message ?? "error"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "deal.stage_changed",
      entityType: "deal",
      entityId: data.id,
      metadata: {
        title: existing.title,
        from_stage: existing.stage,
        to_stage: params.stage,
      },
    },
    supabase
  );

  return data;
}

export async function assignDealAgentRecord(params: {
  organizationId: string;
  actorUserId: string;
  dealId: string;
  assignedTo: string | null;
}): Promise<DealRow> {
  const supabase = await createServerSupabaseClient();

  if (params.assignedTo) {
    await assertOrganizationReferences(supabase, params.organizationId, {
      assignedUserId: params.assignedTo,
    });
  }

  const { data, error } = await supabase
    .from("deals")
    .update({
      assigned_to: params.assignedTo,
    })
    .eq("id", params.dealId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo reasignar la oportunidad: ${error?.message ?? "error"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "deal.assigned",
      entityType: "deal",
      entityId: data.id,
      metadata: {
        title: data.title,
        assigned_to: params.assignedTo,
      },
    },
    supabase
  );

  return data;
}

export async function softDeleteDealRecord(params: {
  organizationId: string;
  actorUserId: string;
  dealId: string;
}): Promise<void> {
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase
    .from("deals")
    .update({
      deleted_at: new Date().toISOString(),
    })
    .eq("id", params.dealId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .select("id, title")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo eliminar la oportunidad: ${error?.message ?? "no encontrada"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "deal.deleted",
      entityType: "deal",
      entityId: data.id,
      metadata: {
        title: data.title,
      },
    },
    supabase
  );
}
