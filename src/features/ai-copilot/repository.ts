import { recordAuditLog } from "@/shared/audit";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import type {
  AiActionProposalRow,
  AuditLogRow,
  CalendarEventRow,
  Json,
} from "@/shared/db/types";
import {
  buildCalendarProposalReasoning,
  extractProposalPayload,
  mapCalendarRowsToConflicts,
  parseSchedulingPrompt,
} from "./domain";

export async function listAiActionProposals(
  organizationId: string,
  limit = 20
): Promise<AiActionProposalRow[]> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("ai_action_proposals")
    .select("*")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(`No se pudieron cargar las propuestas de IA: ${error.message}`);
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
    throw new Error(`No se pudieron cargar los eventos de calendario: ${error.message}`);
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
    throw new Error(`No se pudieron cargar los registros de auditoría: ${error.message}`);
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
    throw new Error(`Error al verificar choques de calendario: ${error.message}`);
  }

  return mapCalendarRowsToConflicts(data ?? []);
}

export async function createScheduleProposalFromPrompt(params: {
  organizationId: string;
  userId: string;
  prompt: string;
  pathname: string;
}): Promise<AiActionProposalRow> {
  const supabase = await createServerSupabaseClient();
  const intent = parseSchedulingPrompt(params.prompt, params.pathname);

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

  return proposal;
}

export async function approveAndExecuteAiProposal(params: {
  organizationId: string;
  userId: string;
  proposalId: string;
}): Promise<{
  proposal: AiActionProposalRow;
  createdEntityId: string;
  summary: string;
}> {
  const supabase = await createServerSupabaseClient();

  const { data: existing, error: fetchError } = await supabase
    .from("ai_action_proposals")
    .select("*")
    .eq("id", params.proposalId)
    .eq("organization_id", params.organizationId)
    .maybeSingle();

  if (fetchError || !existing) {
    throw new Error("No encontramos la propuesta solicitada en tu organización.");
  }

  if (existing.status !== "pending") {
    throw new Error("Esta propuesta ya fue revisada anteriormente.");
  }

  const parsedPayload = extractProposalPayload(existing);
  if (!parsedPayload) {
    throw new Error("El payload de la propuesta es inválido.");
  }

  const reviewedAt = new Date().toISOString();

  if (parsedPayload.kind === "create_calendar_event") {
    const { data: createdEvent, error: insertError } = await supabase
      .from("calendar_events")
      .insert({
        organization_id: params.organizationId,
        assigned_to: params.userId,
        title: parsedPayload.title,
        description: parsedPayload.description || null,
        event_type: parsedPayload.event_type,
        start_at: parsedPayload.start_at,
        end_at: parsedPayload.end_at,
        status: "scheduled",
        reminder_24h_enabled: true,
      })
      .select("id, title, start_at, end_at, reminder_24h_enabled")
      .single();

    if (insertError || !createdEvent) {
      await supabase
        .from("ai_action_proposals")
        .update({
          status: "failed",
          reviewed_by: params.userId,
          reviewed_at: reviewedAt,
        })
        .eq("id", existing.id);

      throw new Error(
        `No se pudo agendar el evento en calendario: ${
          insertError?.message ?? "error desconocido"
        }`
      );
    }

    const updatedPayload: Json = {
      ...(existing.payload && typeof existing.payload === "object" && !Array.isArray(existing.payload)
        ? existing.payload
        : {}),
      created_event_id: createdEvent.id,
    };

    const { data: updatedProposal, error: updateError } = await supabase
      .from("ai_action_proposals")
      .update({
        status: "executed",
        reviewed_by: params.userId,
        reviewed_at: reviewedAt,
        payload: updatedPayload,
      })
      .eq("id", existing.id)
      .select("*")
      .single();

    if (updateError || !updatedProposal) {
      throw new Error(
        `Evento agendado pero falló la actualización de propuesta: ${updateError?.message}`
      );
    }

    await recordAuditLog(
      {
        organizationId: params.organizationId,
        actorType: "user",
        actorId: params.userId,
        action: "calendar_event.created_from_ai_proposal",
        entityType: "calendar_event",
        entityId: createdEvent.id,
        metadata: {
          proposal_id: existing.id,
          title: createdEvent.title,
          start_at: createdEvent.start_at,
          end_at: createdEvent.end_at,
          reminder_24h_enabled: createdEvent.reminder_24h_enabled,
        },
      },
      supabase
    );

    return {
      proposal: updatedProposal,
      createdEntityId: createdEvent.id,
      summary: `Evento "${createdEvent.title}" agendado en Calendario con recordatorio 24h activado.`,
    };
  }

  // Caso add_daily_schedule_item
  const { data: createdItem, error: itemError } = await supabase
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

  if (itemError || !createdItem) {
    await supabase
      .from("ai_action_proposals")
      .update({
        status: "failed",
        reviewed_by: params.userId,
        reviewed_at: reviewedAt,
      })
      .eq("id", existing.id);

    throw new Error(
      `No se pudo agregar al cronograma diario: ${itemError?.message ?? "error"}`
    );
  }

  const updatedPayload: Json = {
    ...(existing.payload && typeof existing.payload === "object" && !Array.isArray(existing.payload)
      ? existing.payload
      : {}),
    created_item_id: createdItem.id,
  };

  const { data: updatedProposal, error: updateError } = await supabase
    .from("ai_action_proposals")
    .update({
      status: "executed",
      reviewed_by: params.userId,
      reviewed_at: reviewedAt,
      payload: updatedPayload,
    })
    .eq("id", existing.id)
    .select("*")
    .single();

  if (updateError || !updatedProposal) {
    throw new Error(
      `Ítem agregado al cronograma pero falló la actualización de propuesta: ${updateError?.message}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.userId,
      action: "daily_schedule_item.created_from_ai_proposal",
      entityType: "daily_schedule_item",
      entityId: createdItem.id,
      metadata: {
        proposal_id: existing.id,
        title: createdItem.title,
        scheduled_date: createdItem.scheduled_date,
        scheduled_time: createdItem.scheduled_time,
        source: "ai",
      },
    },
    supabase
  );

  return {
    proposal: updatedProposal,
    createdEntityId: createdItem.id,
    summary: `Ítem "${createdItem.title}" agregado al Cronograma diario con etiqueta IA.`,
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
      `No se pudo rechazar la propuesta: ${error?.message ?? "ya fue revisada"}`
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
