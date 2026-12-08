import { recordAuditLog } from "@/shared/audit";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import { assertOrganizationReferences } from "@/shared/db/tenant-guards";
import type {
  AiActionProposalRow,
  AuditLogRow,
  CalendarEventRow,
  Json,
} from "@/shared/db/types";
import {
  DEFAULT_TIMEZONE,
  extractIsoDateInTimezone,
  extractTimeInTimezone,
  getOrgTodayIsoDate,
} from "@/shared/lib/dates";
import { sendOrganizationWebPush } from "@/shared/notifications/push";
import {
  buildCalendarProposalReasoning,
  extractProposalPayload,
  mapCalendarRowsToConflicts,
  parseSchedulingPrompt,
} from "./domain";

export async function listAiActionProposals(
  organizationId: string,
  limit = 25
): Promise<AiActionProposalRow[]> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("ai_action_proposals")
    .select("*")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(
      `No se pudieron cargar las propuestas de IA: ${error.message}`
    );
  }

  return data ?? [];
}

export async function listUpcomingCalendarEvents(
  organizationId: string,
  limit = 30
): Promise<CalendarEventRow[]> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("calendar_events")
    .select("*")
    .eq("organization_id", organizationId)
    .neq("status", "canceled")
    .order("start_at", { ascending: true })
    .limit(limit);

  if (error) {
    throw new Error(
      `No se pudieron cargar los eventos de calendario: ${error.message}`
    );
  }

  return data ?? [];
}

export async function listRecentAuditLogs(
  organizationId: string,
  limit = 25
): Promise<AuditLogRow[]> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("audit_logs")
    .select("*")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(
      `No se pudieron cargar los registros de auditoría: ${error.message}`
    );
  }

  return data ?? [];
}

export async function findConflictingCalendarEvents(
  organizationId: string,
  startAtIso: string,
  endAtIso: string
) {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("calendar_events")
    .select("id, title, start_at, end_at")
    .eq("organization_id", organizationId)
    .in("status", ["scheduled", "confirmed"])
    .lt("start_at", endAtIso)
    .gt("end_at", startAtIso)
    .order("start_at", { ascending: true });

  if (error) {
    throw new Error(
      `Error al verificar choques de calendario: ${error.message}`
    );
  }

  return mapCalendarRowsToConflicts(data ?? []);
}

export async function createScheduleProposalFromPrompt(params: {
  organizationId: string;
  userId: string;
  prompt: string;
  pathname: string;
  timezone?: string;
}): Promise<AiActionProposalRow> {
  const supabase = await createServerSupabaseClient();
  const tz = params.timezone ?? DEFAULT_TIMEZONE;
  const intent = parseSchedulingPrompt(params.prompt, params.pathname, tz);

  let payload: Json;
  let reasoning: string;

  if (intent.actionType === "add_daily_schedule_item") {
    payload = {
      kind: "add_daily_schedule_item",
      title: intent.title,
      scheduled_date: intent.scheduledDate,
      scheduled_time: intent.scheduledTime,
      source: "ai",
      context_pathname: params.pathname,
    };
    reasoning = `Propongo sumar esta actividad al cronograma diario de hoy (${intent.scheduledDate}) con etiqueta de origen IA. Requiere tu confirmación antes de escribirse en base de datos.`;
  } else {
    const startAtIso = intent.startAt.toISOString();
    const endAtIso = intent.endAt.toISOString();
    const conflicts = await findConflictingCalendarEvents(
      params.organizationId,
      startAtIso,
      endAtIso
    );

    payload = {
      kind: "create_calendar_event",
      title: intent.title,
      description: intent.description,
      event_type: intent.eventType,
      start_at: startAtIso,
      end_at: endAtIso,
      reminder_24h_enabled: true,
      context_pathname: params.pathname,
      conflicts: conflicts.map((c) => ({
        id: c.id,
        title: c.title,
        start_at: c.start_at,
        end_at: c.end_at,
      })),
    };

    reasoning = buildCalendarProposalReasoning({
      startAtIso,
      endAtIso,
      conflicts,
      pathname: params.pathname,
      timezone: tz,
    });
  }

  const { data: proposal, error } = await supabase
    .from("ai_action_proposals")
    .insert({
      organization_id: params.organizationId,
      requested_by_user_id: params.userId,
      action_type: intent.actionType,
      title: intent.title,
      reasoning,
      payload,
      status: "pending",
    })
    .select("*")
    .single();

  if (error || !proposal) {
    throw new Error(
      `No se pudo crear la propuesta de IA: ${error?.message ?? "sin datos"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "ai_agent",
      actorId: params.userId,
      action: "ai_proposal.created",
      entityType: "ai_action_proposal",
      entityId: proposal.id,
      metadata: {
        action_type: proposal.action_type,
        title: proposal.title,
        pathname: params.pathname,
      },
    },
    supabase
  );

  await sendOrganizationWebPush({
    organizationId: params.organizationId,
    payload: {
      title: "Nueva propuesta de Gest AI",
      body: proposal.title.slice(0, 140),
      url: "/ai",
    },
  }).catch(() => undefined);

  return proposal;
}

export async function getPendingProposalById(
  organizationId: string,
  proposalId: string
): Promise<AiActionProposalRow> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("ai_action_proposals")
    .select("*")
    .eq("id", proposalId)
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (error || !data) {
    throw new Error(
      "No encontramos la propuesta solicitada en tu organización."
    );
  }
  if (data.status !== "pending") {
    throw new Error("Esta propuesta ya fue revisada anteriormente.");
  }
  return data;
}

export async function approveAndExecuteAiProposal(params: {
  organizationId: string;
  userId: string;
  existing: AiActionProposalRow;
  timezone?: string;
}): Promise<{
  proposal: AiActionProposalRow;
  createdEntityId: string;
  summary: string;
}> {
  const supabase = await createServerSupabaseClient();
  const { existing } = params;
  const tz = params.timezone ?? DEFAULT_TIMEZONE;

  const parsedPayload = extractProposalPayload(existing, tz);
  if (!parsedPayload) {
    throw new Error("El payload de la propuesta es inválido.");
  }

  const reviewedAt = new Date().toISOString();

  // Claim atómico `pending -> approved` antes de ejecutar efectos secundarios
  // (previene doble ejecución por doble clic o peticiones concurrentes).
  const { data: claimedProposal, error: claimError } = await supabase
    .from("ai_action_proposals")
    .update({
      status: "approved",
      reviewed_by: params.userId,
      reviewed_at: reviewedAt,
    })
    .eq("id", existing.id)
    .eq("organization_id", params.organizationId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();

  if (claimError || !claimedProposal) {
    throw new Error("Esta propuesta ya fue aprobada o procesada anteriormente.");
  }

  const basePayload =
    existing.payload &&
    typeof existing.payload === "object" &&
    !Array.isArray(existing.payload)
      ? existing.payload
      : {};

  async function markExecuted(
    extraPayload: Record<string, Json>,
    audit: { action: string; entityType: string; entityId: string; metadata: Record<string, Json> }
  ): Promise<AiActionProposalRow> {
    const { data: updatedProposal, error: updateError } = await supabase
      .from("ai_action_proposals")
      .update({
        status: "executed",
        reviewed_by: params.userId,
        reviewed_at: reviewedAt,
        payload: { ...basePayload, ...extraPayload },
      })
      .eq("id", existing.id)
      .eq("organization_id", params.organizationId)
      .eq("status", "approved")
      .select("*")
      .single();

    if (updateError || !updatedProposal) {
      throw new Error(
        `Acción ejecutada pero falló la actualización de propuesta: ${updateError?.message}`
      );
    }

    await recordAuditLog(
      {
        organizationId: params.organizationId,
        actorType: "user",
        actorId: params.userId,
        action: audit.action,
        entityType: audit.entityType,
        entityId: audit.entityId,
        metadata: { proposal_id: existing.id, ...audit.metadata },
      },
      supabase
    );

    return updatedProposal;
  }

  async function markFailed(message: string): Promise<never> {
    await supabase
      .from("ai_action_proposals")
      .update({
        status: "failed",
        reviewed_by: params.userId,
        reviewed_at: reviewedAt,
        execution_error: message.slice(0, 400),
      })
      .eq("id", existing.id)
      .eq("organization_id", params.organizationId);
    throw new Error(message);
  }

  // 1. create_calendar_event (+ cronograma si cae hoy + avanzar deal si aplica)
  if (parsedPayload.kind === "create_calendar_event") {
    try {
      await assertOrganizationReferences(supabase, params.organizationId, {
        propertyId: parsedPayload.property_id ?? null,
        contactIds: [parsedPayload.contact_id ?? null],
        dealId: parsedPayload.deal_id ?? null,
      });
    } catch (refError) {
      await markFailed(
        refError instanceof Error
          ? refError.message
          : "Referencia inválida para la organización."
      );
    }

    const { data: createdEvent, error } = await supabase
      .from("calendar_events")
      .insert({
        organization_id: params.organizationId,
        assigned_to: params.userId,
        property_id: parsedPayload.property_id ?? null,
        contact_id: parsedPayload.contact_id ?? null,
        deal_id: parsedPayload.deal_id ?? null,
        title: parsedPayload.title,
        description: parsedPayload.description || null,
        event_type: parsedPayload.event_type,
        start_at: parsedPayload.start_at,
        end_at: parsedPayload.end_at,
        status: "scheduled",
        reminder_24h_enabled: parsedPayload.reminder_24h_enabled,
      })
      .select("id, title, start_at, end_at, reminder_24h_enabled")
      .single();

    if (error || !createdEvent) {
      await markFailed(
        `No se pudo agendar el evento: ${error?.message ?? "error"}`
      );
    }

    const startDateIso = extractIsoDateInTimezone(createdEvent!.start_at, tz);
    if (startDateIso === getOrgTodayIsoDate(tz)) {
      const timeStr = `${extractTimeInTimezone(createdEvent!.start_at, tz)}:00`;
      await supabase.from("daily_schedule_items").insert({
        organization_id: params.organizationId,
        assigned_to: params.userId,
        title: createdEvent!.title,
        source: "ai",
        scheduled_date: startDateIso,
        scheduled_time: timeStr,
        status: "pending",
        related_entity_type: "calendar_event",
        related_entity_id: createdEvent!.id,
      });
    }

    if (parsedPayload.event_type === "showing" && parsedPayload.deal_id) {
      await supabase
        .from("deals")
        .update({
          stage: "visit_pending",
          stage_changed_at: reviewedAt,
        })
        .eq("id", parsedPayload.deal_id)
        .eq("organization_id", params.organizationId)
        .eq("stage", "ai_qualified");
    }

    const updatedProposal = await markExecuted(
      { created_event_id: createdEvent!.id },
      {
        action: "calendar_event.created_from_ai_proposal",
        entityType: "calendar_event",
        entityId: createdEvent!.id,
        metadata: {
          title: createdEvent!.title,
          start_at: createdEvent!.start_at,
          reminder_24h_enabled: createdEvent!.reminder_24h_enabled,
        },
      }
    );

    return {
      proposal: updatedProposal,
      createdEntityId: createdEvent!.id,
      summary: `Evento "${createdEvent!.title}" agendado en Calendario con recordatorio 24h.`,
    };
  }

  // 2. add_daily_schedule_item
  if (parsedPayload.kind === "add_daily_schedule_item") {
    const { data: createdItem, error } = await supabase
      .from("daily_schedule_items")
      .insert({
        organization_id: params.organizationId,
        assigned_to: params.userId,
        title: parsedPayload.title,
        source: "ai",
        scheduled_date: parsedPayload.scheduled_date,
        scheduled_time: parsedPayload.scheduled_time,
        status: "pending",
      })
      .select("id, title, scheduled_date, scheduled_time")
      .single();

    if (error || !createdItem) {
      await markFailed(
        `No se pudo agregar al cronograma diario: ${error?.message ?? "error"}`
      );
    }

    const updatedProposal = await markExecuted(
      { created_item_id: createdItem!.id },
      {
        action: "daily_schedule_item.created_from_ai_proposal",
        entityType: "daily_schedule_item",
        entityId: createdItem!.id,
        metadata: { title: createdItem!.title, source: "ai" },
      }
    );

    return {
      proposal: updatedProposal,
      createdEntityId: createdItem!.id,
      summary: `Ítem "${createdItem!.title}" sumado al Cronograma diario con etiqueta IA.`,
    };
  }

  // 3. create_task
  if (parsedPayload.kind === "create_task") {
    const { data: createdTask, error } = await supabase
      .from("tasks")
      .insert({
        organization_id: params.organizationId,
        assigned_to: params.userId,
        created_by: params.userId,
        title: parsedPayload.title,
        description: parsedPayload.description || null,
        priority: parsedPayload.priority,
        status: "pending",
      })
      .select("id, title, priority")
      .single();

    if (error || !createdTask) {
      await markFailed(
        `No se pudo crear la tarea: ${error?.message ?? "error"}`
      );
    }

    const updatedProposal = await markExecuted(
      { created_task_id: createdTask!.id },
      {
        action: "task.created_from_ai_proposal",
        entityType: "task",
        entityId: createdTask!.id,
        metadata: { title: createdTask!.title, priority: createdTask!.priority },
      }
    );

    return {
      proposal: updatedProposal,
      createdEntityId: createdTask!.id,
      summary: `Tarea "${createdTask!.title}" creada en el Dashboard.`,
    };
  }

  // 4. create_property
  if (parsedPayload.kind === "create_property") {
    const { data: createdProperty, error } = await supabase
      .from("properties")
      .insert({
        organization_id: params.organizationId,
        assigned_agent_id: params.userId,
        title: parsedPayload.title,
        operation_type: parsedPayload.operation_type,
        status: "available",
        price: parsedPayload.price,
        currency: parsedPayload.currency,
        neighborhood: parsedPayload.neighborhood,
        description: parsedPayload.description,
      })
      .select("id, title")
      .single();

    if (error || !createdProperty) {
      await markFailed(
        `No se pudo cargar la propiedad: ${error?.message ?? "error"}`
      );
    }

    const updatedProposal = await markExecuted(
      { created_property_id: createdProperty!.id },
      {
        action: "property.created_from_ai_proposal",
        entityType: "property",
        entityId: createdProperty!.id,
        metadata: { title: createdProperty!.title },
      }
    );

    return {
      proposal: updatedProposal,
      createdEntityId: createdProperty!.id,
      summary: `Propiedad "${createdProperty!.title}" creada en Mis propiedades.`,
    };
  }

  // 5. create_contact
  if (parsedPayload.kind === "create_contact") {
    const { data: createdContact, error } = await supabase
      .from("contacts")
      .insert({
        organization_id: params.organizationId,
        assigned_to: params.userId,
        full_name: parsedPayload.full_name,
        phone: parsedPayload.phone,
        email: parsedPayload.email,
        contact_roles: parsedPayload.contact_roles,
        currency: parsedPayload.currency,
        notes: parsedPayload.notes,
        source_channel: "manual",
      })
      .select("id, full_name")
      .single();

    if (error || !createdContact) {
      await markFailed(
        `No se pudo crear el contacto: ${error?.message ?? "error"}`
      );
    }

    const updatedProposal = await markExecuted(
      { created_contact_id: createdContact!.id },
      {
        action: "contact.created_from_ai_proposal",
        entityType: "contact",
        entityId: createdContact!.id,
        metadata: { full_name: createdContact!.full_name },
      }
    );

    return {
      proposal: updatedProposal,
      createdEntityId: createdContact!.id,
      summary: `Contacto "${createdContact!.full_name}" guardado en Contactos.`,
    };
  }

  // 6. enable_human_takeover
  const { data: updatedConv, error: takeoverErr } = await supabase
    .from("conversations")
    .update({
      ai_mode: "human_takeover",
      takeover_by: params.userId,
      takeover_at: reviewedAt,
    })
    .eq("id", parsedPayload.conversation_id)
    .eq("organization_id", params.organizationId)
    .select("id")
    .maybeSingle();

  if (takeoverErr || !updatedConv) {
    await markFailed(
      takeoverErr
        ? `No se pudo activar Human Takeover: ${takeoverErr.message}`
        : "No se encontró la conversación solicitada en tu organización."
    );
  }

  const updatedProposal = await markExecuted(
    { conversation_id: parsedPayload.conversation_id },
    {
      action: "conversation.takeover_from_ai_proposal",
      entityType: "conversation",
      entityId: parsedPayload.conversation_id,
      metadata: { reason: parsedPayload.reason },
    }
  );

  return {
    proposal: updatedProposal,
    createdEntityId: parsedPayload.conversation_id,
    summary: "Human Takeover activado en la conversación del Inbox.",
  };
}

export async function rejectAiActionProposal(params: {
  organizationId: string;
  userId: string;
  proposalId: string;
}): Promise<AiActionProposalRow> {
  const supabase = await createServerSupabaseClient();

  const { data: updated, error } = await supabase
    .from("ai_action_proposals")
    .update({
      status: "rejected",
      reviewed_by: params.userId,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", params.proposalId)
    .eq("organization_id", params.organizationId)
    .eq("status", "pending")
    .select("*")
    .single();

  if (error || !updated) {
    throw new Error(
      `No se pudo rechazar la propuesta: ${
        error?.message ?? "ya fue revisada"
      }`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.userId,
      action: "ai_proposal.rejected",
      entityType: "ai_action_proposal",
      entityId: updated.id,
      metadata: {
        action_type: updated.action_type,
        title: updated.title,
      },
    },
    supabase
  );

  return updated;
}
