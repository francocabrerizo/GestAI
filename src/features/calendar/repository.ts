import { recordAuditLog } from "@/shared/audit";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import { assertOrganizationReferences } from "@/shared/db/tenant-guards";
import type {
  CalendarEventRow,
  CalendarEventStatus,
  CalendarEventType,
} from "@/shared/db/types";
import {
  formatDateTimeInTimezone,
  getOrgTodayIsoDate,
  localDateTimeToUtcIso,
  shiftIsoDateDays,
} from "@/shared/lib/dates";
import { dispatchOutboundWhatsAppReminder } from "@/shared/messaging/reminder-dispatcher";
import {
  normalizeCalendarEventStatus,
  normalizeCalendarEventType,
  type CalendarEventViewItem,
  type CalendarWorkspaceData,
} from "./domain";

export function buildCalendarMonthWindowUtc(
  year: number,
  monthIndex: number,
  timezone: string
): { rangeStartIso: string; rangeEndIso: string } {
  const pad2 = (n: number) => String(n).padStart(2, "0");
  const firstOfMonthIso = `${year}-${pad2(monthIndex + 1)}-01`;
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const lastOfMonthIso = `${year}-${pad2(monthIndex + 1)}-${pad2(lastDay)}`;

  // Margen de 7 días antes y después para cubrir celdas adyacentes de la grilla de 6 semanas
  const paddedStartIso = shiftIsoDateDays(firstOfMonthIso, -7);
  const paddedEndIso = shiftIsoDateDays(lastOfMonthIso, 7);

  return {
    rangeStartIso: localDateTimeToUtcIso(paddedStartIso, "00:00", timezone),
    rangeEndIso: localDateTimeToUtcIso(paddedEndIso, "23:59", timezone),
  };
}

async function listCalendarEventsInUtcRange(params: {
  organizationId: string;
  rangeStartIso: string;
  rangeEndIso: string;
}): Promise<CalendarEventViewItem[]> {
  const supabase = await createServerSupabaseClient();

  const [eventsRes, propertiesRes, contactsRes, dealsRes, membersRes] =
    await Promise.all([
      supabase
        .from("calendar_events")
        .select("*")
        .eq("organization_id", params.organizationId)
        .gte("start_at", params.rangeStartIso)
        .lte("start_at", params.rangeEndIso)
        .order("start_at", { ascending: true }),
      supabase
        .from("properties")
        .select("id, title, code")
        .eq("organization_id", params.organizationId)
        .is("deleted_at", null),
      supabase
        .from("contacts")
        .select("id, full_name, phone")
        .eq("organization_id", params.organizationId)
        .is("deleted_at", null),
      supabase
        .from("deals")
        .select("id, title")
        .eq("organization_id", params.organizationId)
        .is("deleted_at", null),
      supabase
        .from("organization_members")
        .select(
          "user_id, is_active, users!organization_members_user_id_fkey(id, full_name)"
        )
        .eq("organization_id", params.organizationId)
        .eq("is_active", true),
    ]);

  if (eventsRes.error) {
    throw new Error(
      `Error al consultar eventos de calendario: ${eventsRes.error.message}`
    );
  }

  const propertyMap = new Map(
    (propertiesRes.data ?? []).map((p) => [
      p.id,
      { title: p.title, code: p.code },
    ])
  );
  const contactMap = new Map(
    (contactsRes.data ?? []).map((c) => [
      c.id,
      { fullName: c.full_name, phone: c.phone },
    ])
  );
  const dealMap = new Map(
    (dealsRes.data ?? []).map((d) => [d.id, { title: d.title }])
  );
  const agentMap = new Map<string, { fullName: string }>();
  for (const m of membersRes.data ?? []) {
    const u = Array.isArray(m.users) ? m.users[0] : m.users;
    if (u) agentMap.set(u.id, { fullName: u.full_name });
  }

  return (eventsRes.data ?? []).map((row) => {
    const prop = row.property_id ? propertyMap.get(row.property_id) : undefined;
    const contact = row.contact_id ? contactMap.get(row.contact_id) : undefined;
    const deal = row.deal_id ? dealMap.get(row.deal_id) : undefined;
    const agent = row.assigned_to ? agentMap.get(row.assigned_to) : undefined;

    return {
      id: row.id,
      title: row.title,
      description: row.description,
      eventType: normalizeCalendarEventType(row.event_type),
      status: normalizeCalendarEventStatus(row.status),
      startAt: row.start_at,
      endAt: row.end_at,
      reminder24hEnabled: row.reminder_24h_enabled,
      reminder24hSentAt: row.reminder_24h_sent_at,
      leadConfirmedAt: row.lead_confirmed_at,
      assignedTo: row.assigned_to,
      assignedAgentName: agent?.fullName ?? null,
      propertyId: row.property_id,
      propertyTitle: prop
        ? prop.code
          ? `[${prop.code}] ${prop.title}`
          : prop.title
        : null,
      contactId: row.contact_id,
      contactName: contact?.fullName ?? null,
      contactPhone: contact?.phone ?? null,
      dealId: row.deal_id,
      dealTitle: deal?.title ?? null,
      workOrderId: row.work_order_id ?? null,
    };
  });
}

export async function listCalendarEventsForMonth(params: {
  organizationId: string;
  year: number;
  monthIndex: number;
  timezone: string;
}): Promise<CalendarEventViewItem[]> {
  const { rangeStartIso, rangeEndIso } = buildCalendarMonthWindowUtc(
    params.year,
    params.monthIndex,
    params.timezone
  );

  return listCalendarEventsInUtcRange({
    organizationId: params.organizationId,
    rangeStartIso,
    rangeEndIso,
  });
}

export async function listCalendarEventsForRange(params: {
  organizationId: string;
  startIsoDate: string;
  endIsoDate: string;
  timezone: string;
}): Promise<CalendarEventViewItem[]> {
  const rangeStartIso = localDateTimeToUtcIso(
    params.startIsoDate,
    "00:00",
    params.timezone
  );
  const rangeEndIso = localDateTimeToUtcIso(
    params.endIsoDate,
    "23:59",
    params.timezone
  );

  return listCalendarEventsInUtcRange({
    organizationId: params.organizationId,
    rangeStartIso,
    rangeEndIso,
  });
}

export async function getCalendarWorkspaceData(params: {
  organizationId: string;
  organizationName: string;
  timezone: string;
  currentUserId: string;
  canWrite: boolean;
  year?: number;
  monthIndex?: number;
}): Promise<CalendarWorkspaceData> {
  const supabase = await createServerSupabaseClient();
  const todayIso = getOrgTodayIsoDate(params.timezone);
  const [todayYear, todayMonth] = todayIso.split("-").map(Number);
  const targetYear = params.year ?? (todayYear || 2026);
  const targetMonthIndex = params.monthIndex ?? (todayMonth || 1) - 1;
  const { rangeStartIso, rangeEndIso } = buildCalendarMonthWindowUtc(
    targetYear,
    targetMonthIndex,
    params.timezone
  );

  const [eventsRes, propertiesRes, contactsRes, dealsRes, membersRes] =
    await Promise.all([
      supabase
        .from("calendar_events")
        .select("*")
        .eq("organization_id", params.organizationId)
        .gte("start_at", rangeStartIso)
        .lte("start_at", rangeEndIso)
        .order("start_at", { ascending: true }),
      supabase
        .from("properties")
        .select("id, title, code, assigned_agent_id")
        .eq("organization_id", params.organizationId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false }),
      supabase
        .from("contacts")
        .select("id, full_name, phone, email")
        .eq("organization_id", params.organizationId)
        .is("deleted_at", null)
        .order("full_name", { ascending: true }),
      supabase
        .from("deals")
        .select("id, title, stage, contact_id, property_id, assigned_to")
        .eq("organization_id", params.organizationId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false }),
      supabase
        .from("organization_members")
        .select(
          "user_id, is_active, users!organization_members_user_id_fkey(id, full_name, email)"
        )
        .eq("organization_id", params.organizationId)
        .eq("is_active", true),
    ]);

  if (eventsRes.error) {
    throw new Error(
      `Error al consultar eventos de calendario: ${eventsRes.error.message}`
    );
  }

  const propertyMap = new Map<string, { title: string; code: string | null }>();
  for (const p of propertiesRes.data ?? []) {
    propertyMap.set(p.id, { title: p.title, code: p.code });
  }

  const contactMap = new Map<
    string,
    { fullName: string; phone: string | null; email: string | null }
  >();
  for (const c of contactsRes.data ?? []) {
    contactMap.set(c.id, {
      fullName: c.full_name,
      phone: c.phone,
      email: c.email,
    });
  }

  const dealMap = new Map<string, { title: string }>();
  for (const d of dealsRes.data ?? []) {
    dealMap.set(d.id, { title: d.title });
  }

  const agentMap = new Map<string, { fullName: string; email: string }>();
  for (const m of membersRes.data ?? []) {
    const u = Array.isArray(m.users) ? m.users[0] : m.users;
    if (u) {
      agentMap.set(u.id, { fullName: u.full_name, email: u.email });
    }
  }

  const events: CalendarEventViewItem[] = (eventsRes.data ?? []).map((row) => {
    const prop = row.property_id ? propertyMap.get(row.property_id) : undefined;
    const contact = row.contact_id ? contactMap.get(row.contact_id) : undefined;
    const deal = row.deal_id ? dealMap.get(row.deal_id) : undefined;
    const agent = row.assigned_to ? agentMap.get(row.assigned_to) : undefined;

    return {
      id: row.id,
      title: row.title,
      description: row.description,
      eventType: normalizeCalendarEventType(row.event_type),
      status: normalizeCalendarEventStatus(row.status),
      startAt: row.start_at,
      endAt: row.end_at,
      reminder24hEnabled: row.reminder_24h_enabled,
      reminder24hSentAt: row.reminder_24h_sent_at,
      leadConfirmedAt: row.lead_confirmed_at,
      assignedTo: row.assigned_to,
      assignedAgentName: agent?.fullName ?? null,
      propertyId: row.property_id,
      propertyTitle: prop
        ? prop.code
          ? `[${prop.code}] ${prop.title}`
          : prop.title
        : null,
      contactId: row.contact_id,
      contactName: contact?.fullName ?? null,
      contactPhone: contact?.phone ?? null,
      dealId: row.deal_id,
      dealTitle: deal?.title ?? null,
      workOrderId: row.work_order_id ?? null,
    };
  });

  return {
    events,
    properties: (propertiesRes.data ?? []).map((p) => ({
      id: p.id,
      label: p.code ? `[${p.code}] ${p.title}` : p.title,
      assignedTo: p.assigned_agent_id,
    })),
    contacts: (contactsRes.data ?? []).map((c) => ({
      id: c.id,
      label: c.full_name,
      secondary: c.phone ?? c.email,
    })),
    deals: (dealsRes.data ?? []).map((d) => ({
      id: d.id,
      label: d.title,
      contactId: d.contact_id,
      propertyId: d.property_id,
      assignedTo: d.assigned_to,
    })),
    agents: Array.from(agentMap.entries()).map(([id, a]) => ({
      id,
      label: a.fullName,
      secondary: a.email,
    })),
    currentUserId: params.currentUserId,
    organizationName: params.organizationName,
    organizationTimezone: params.timezone,
    todayIso: getOrgTodayIsoDate(params.timezone),
    canWrite: params.canWrite,
  };
}

export interface CalendarConflictSummary {
  id: string;
  title: string;
  startAt: string;
  endAt: string;
}

export async function findCalendarConflicts(params: {
  organizationId: string;
  startAtIso: string;
  endAtIso: string;
  assignedTo?: string | null;
  excludeEventId?: string;
}): Promise<CalendarConflictSummary[]> {
  const supabase = await createServerSupabaseClient();

  let query = supabase
    .from("calendar_events")
    .select("id, title, start_at, end_at")
    .eq("organization_id", params.organizationId)
    .in("status", ["scheduled", "confirmed"])
    .lt("start_at", params.endAtIso)
    .gt("end_at", params.startAtIso);

  if (params.assignedTo) {
    query = query.eq("assigned_to", params.assignedTo);
  }
  if (params.excludeEventId) {
    query = query.neq("id", params.excludeEventId);
  }

  const { data } = await query.limit(5);
  return (data ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    startAt: row.start_at,
    endAt: row.end_at,
  }));
}

export async function createCalendarEventRecord(params: {
  organizationId: string;
  timezone: string;
  actorUserId: string;
  title: string;
  description?: string;
  eventType: CalendarEventType;
  date: string;
  startTime: string;
  endTime: string;
  assignedTo?: string;
  propertyId?: string;
  contactId?: string;
  dealId?: string;
  reminder24hEnabled: boolean;
  syncToDailySchedule: boolean;
}): Promise<{ event: CalendarEventRow; dealAdvanced: boolean }> {
  const supabase = await createServerSupabaseClient();

  const startAt = localDateTimeToUtcIso(
    params.date,
    params.startTime,
    params.timezone
  );
  const endAt = localDateTimeToUtcIso(
    params.date,
    params.endTime,
    params.timezone
  );
  const effectiveAssignee = params.assignedTo ?? params.actorUserId;

  await assertOrganizationReferences(supabase, params.organizationId, {
    assignedUserId: effectiveAssignee,
    propertyId: params.propertyId ?? null,
    contactIds: [params.contactId ?? null],
    dealId: params.dealId ?? null,
  });

  const { data, error } = await supabase
    .from("calendar_events")
    .insert({
      organization_id: params.organizationId,
      assigned_to: effectiveAssignee,
      property_id: params.propertyId ?? null,
      contact_id: params.contactId ?? null,
      deal_id: params.dealId ?? null,
      title: params.title,
      description: params.description?.trim() || null,
      event_type: params.eventType,
      start_at: startAt,
      end_at: endAt,
      status: "scheduled",
      reminder_24h_enabled: params.reminder24hEnabled,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo agendar el evento: ${error?.message ?? "sin respuesta"}`
    );
  }

  let dealAdvanced = false;

  // Hito oficial de BRIEF.md: agendar una visita mueve el deal vinculado desde
  // `ai_qualified` a `visit_pending` y deja constancia en `audit_logs`.
  if (params.eventType === "showing" && params.dealId) {
    const { data: linkedDeal } = await supabase
      .from("deals")
      .select("id, stage, title")
      .eq("id", params.dealId)
      .eq("organization_id", params.organizationId)
      .is("deleted_at", null)
      .maybeSingle();

    if (linkedDeal && linkedDeal.stage === "ai_qualified") {
      const { error: dealErr } = await supabase
        .from("deals")
        .update({
          stage: "visit_pending",
          stage_changed_at: new Date().toISOString(),
          next_step: `Visita agendada: ${params.date} ${params.startTime}`,
        })
        .eq("id", linkedDeal.id)
        .eq("organization_id", params.organizationId);

      if (!dealErr) {
        dealAdvanced = true;
        await recordAuditLog(
          {
            organizationId: params.organizationId,
            actorType: "user",
            actorId: params.actorUserId,
            action: "deal.stage_auto_advanced",
            entityType: "deal",
            entityId: linkedDeal.id,
            metadata: {
              from_stage: "ai_qualified",
              to_stage: "visit_pending",
              trigger_event_id: data.id,
            },
          },
          supabase
        );
      }
    }
  }

  // Sincronización con Cronograma diario si el evento cae hoy en la zona horaria de la organización
  if (
    params.syncToDailySchedule &&
    params.date === getOrgTodayIsoDate(params.timezone)
  ) {
    await supabase.from("daily_schedule_items").insert({
      organization_id: params.organizationId,
      assigned_to: effectiveAssignee,
      title: params.title,
      source: "broker",
      scheduled_date: params.date,
      scheduled_time: `${params.startTime}:00`,
      status: "pending",
      related_entity_type: "calendar_event",
      related_entity_id: data.id,
    });
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "calendar_event.created",
      entityType: "calendar_event",
      entityId: data.id,
      metadata: {
        title: data.title,
        event_type: data.event_type,
        start_at: data.start_at,
        reminder_24h_enabled: data.reminder_24h_enabled,
        deal_advanced_to_visit_pending: dealAdvanced,
      },
    },
    supabase
  );

  return { event: data, dealAdvanced };
}

export async function updateCalendarEventRecord(params: {
  organizationId: string;
  timezone: string;
  actorUserId: string;
  eventId: string;
  title: string;
  description?: string;
  eventType: CalendarEventType;
  status: CalendarEventStatus;
  date: string;
  startTime: string;
  endTime: string;
  assignedTo?: string;
  propertyId?: string;
  contactId?: string;
  dealId?: string;
  reminder24hEnabled: boolean;
}): Promise<CalendarEventRow> {
  const supabase = await createServerSupabaseClient();

  const startAt = localDateTimeToUtcIso(
    params.date,
    params.startTime,
    params.timezone
  );
  const endAt = localDateTimeToUtcIso(
    params.date,
    params.endTime,
    params.timezone
  );

  await assertOrganizationReferences(supabase, params.organizationId, {
    assignedUserId: params.assignedTo ?? null,
    propertyId: params.propertyId ?? null,
    contactIds: [params.contactId ?? null],
    dealId: params.dealId ?? null,
  });

  const { data, error } = await supabase
    .from("calendar_events")
    .update({
      title: params.title,
      description: params.description?.trim() || null,
      event_type: params.eventType,
      status: params.status,
      start_at: startAt,
      end_at: endAt,
      assigned_to: params.assignedTo ?? null,
      property_id: params.propertyId ?? null,
      contact_id: params.contactId ?? null,
      deal_id: params.dealId ?? null,
      reminder_24h_enabled: params.reminder24hEnabled,
      ...(params.status === "confirmed"
        ? { lead_confirmed_at: new Date().toISOString() }
        : {}),
    })
    .eq("id", params.eventId)
    .eq("organization_id", params.organizationId)
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo actualizar el evento: ${error?.message ?? "no encontrado"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "calendar_event.updated",
      entityType: "calendar_event",
      entityId: data.id,
      metadata: {
        title: data.title,
        status: data.status,
        start_at: data.start_at,
      },
    },
    supabase
  );

  return data;
}

export async function updateCalendarEventStatusRecord(params: {
  organizationId: string;
  actorUserId: string;
  eventId: string;
  status: CalendarEventStatus;
}): Promise<CalendarEventRow> {
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase
    .from("calendar_events")
    .update({
      status: params.status,
      ...(params.status === "confirmed"
        ? { lead_confirmed_at: new Date().toISOString() }
        : {}),
    })
    .eq("id", params.eventId)
    .eq("organization_id", params.organizationId)
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo actualizar el estado del evento: ${
        error?.message ?? "no encontrado"
      }`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: `calendar_event.${params.status}`,
      entityType: "calendar_event",
      entityId: data.id,
      metadata: {
        title: data.title,
        status: params.status,
      },
    },
    supabase
  );

  return data;
}

export interface SendCalendarReminderResult {
  sent: boolean;
  configured: boolean;
  reminderSentAt?: string;
  notice: string;
}

export async function sendCalendarEventReminderRecord(params: {
  organizationId: string;
  organizationName: string;
  actorUserId: string;
  eventId: string;
  timezone: string;
}): Promise<SendCalendarReminderResult> {
  const supabase = await createServerSupabaseClient();

  const { data: event, error: eventErr } = await supabase
    .from("calendar_events")
    .select("*")
    .eq("id", params.eventId)
    .eq("organization_id", params.organizationId)
    .maybeSingle();

  if (eventErr || !event) {
    throw new Error("No se encontró el evento seleccionado.");
  }

  if (event.status === "canceled" || event.status === "completed") {
    throw new Error(
      "Solo se pueden enviar recordatorios para eventos agendados o confirmados."
    );
  }

  if (!event.contact_id) {
    throw new Error(
      "Este evento no tiene un contacto vinculado para enviar el recordatorio."
    );
  }

  const [contactRes, propertyRes, connectionRes] = await Promise.all([
    supabase
      .from("contacts")
      .select("id, full_name, phone, whatsapp_id")
      .eq("id", event.contact_id)
      .eq("organization_id", params.organizationId)
      .is("deleted_at", null)
      .maybeSingle(),
    event.property_id
      ? supabase
          .from("properties")
          .select("id, title, address_line")
          .eq("id", event.property_id)
          .eq("organization_id", params.organizationId)
          .is("deleted_at", null)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from("channel_connections")
      .select("external_account_id")
      .eq("organization_id", params.organizationId)
      .eq("channel", "whatsapp")
      .eq("status", "active")
      .limit(1)
      .maybeSingle(),
  ]);

  const contact = contactRes.data;
  const recipientPhone = contact?.whatsapp_id?.trim() || contact?.phone?.trim();
  if (!contact || !recipientPhone) {
    throw new Error(
      "El contacto vinculado no tiene un número de teléfono o WhatsApp cargado."
    );
  }

  const whenLabel = formatDateTimeInTimezone(event.start_at, params.timezone);
  const propertyLabel = propertyRes.data
    ? propertyRes.data.address_line
      ? `${propertyRes.data.title} (${propertyRes.data.address_line})`
      : propertyRes.data.title
    : null;

  const messageBody = [
    `Hola ${contact.full_name}, te recordamos tu cita con ${params.organizationName}:`,
    `• ${event.title}`,
    `• Fecha y hora: ${whenLabel}`,
    propertyLabel ? `• Propiedad: ${propertyLabel}` : null,
    "¿Confirmás tu asistencia? Respondenos por este medio si necesitás reprogramar.",
  ]
    .filter(Boolean)
    .join("\n");

  const dispatch = await dispatchOutboundWhatsAppReminder({
    organizationId: params.organizationId,
    externalAccountId: connectionRes.data?.external_account_id ?? null,
    recipientPhone,
    recipientName: contact.full_name,
    messageBody,
  });

  // Regla estricta: JAMÁS escribir `reminder_24h_sent_at` si el envío real no tuvo éxito.
  if (!dispatch.configured) {
    return {
      sent: false,
      configured: false,
      notice:
        "No se envió el recordatorio porque el canal de WhatsApp todavía no está conectado en este entorno. El evento no se marcó como avisado.",
    };
  }

  if (!dispatch.sent) {
    return {
      sent: false,
      configured: true,
      notice: dispatch.reason
        ? `No se pudo enviar el recordatorio por WhatsApp (${dispatch.reason}). El evento no se marcó como avisado.`
        : "No se pudo entregar el recordatorio por WhatsApp. El evento no se marcó como avisado.",
    };
  }

  const sentAt = new Date().toISOString();
  const { error: updateErr } = await supabase
    .from("calendar_events")
    .update({ reminder_24h_sent_at: sentAt })
    .eq("id", event.id)
    .eq("organization_id", params.organizationId);

  if (updateErr) {
    throw new Error(
      `El mensaje salió pero no se pudo registrar la confirmación de envío: ${updateErr.message}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "calendar_event.reminder_sent",
      entityType: "calendar_event",
      entityId: event.id,
      metadata: {
        contact_id: contact.id,
        recipient_phone: recipientPhone,
        external_message_id: dispatch.externalMessageId ?? null,
      },
    },
    supabase
  );

  return {
    sent: true,
    configured: true,
    reminderSentAt: sentAt,
    notice: `Recordatorio enviado por WhatsApp a ${contact.full_name}.`,
  };
}
