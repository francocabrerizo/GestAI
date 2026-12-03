import { recordAuditLog } from "@/shared/audit";
import { maybeAutoReplyInboundConversation } from "@/shared/ai/inbound-responder";
import { createAdminSupabaseClient } from "@/shared/db/supabase-admin";
import type { NonNullJson } from "@/shared/db/types";
import { sendOrganizationWebPush } from "@/shared/notifications/push";
import type { ZernioSupportedChannel } from "./zernio";

export type MessagingProvider = "zernio" | "generic";
export type MessagingChannel =
  | "whatsapp"
  | "instagram"
  | "messenger"
  | "portal"
  | "telegram"
  | "sms";

export interface NormalizedInboundWebhookEvent {
  provider: MessagingProvider;
  channel: MessagingChannel;
  externalEventId: string;
  eventType: string;
  externalAccountId: string;
  externalThreadId: string;
  externalMessageId: string | null;
  senderExternalId: string;
  senderName: string;
  senderPhone?: string | null;
  senderEmail?: string | null;
  body: string;
  propertyCodeOrId?: string | null;
  signatureValid: boolean;
  rawPayload: Record<string, unknown>;
}

export interface IngestionResult {
  ok: boolean;
  duplicate?: boolean;
  ignored?: boolean;
  reason?: string;
  organizationId?: string;
  conversationId?: string;
  messageId?: string;
}

/**
 * Pipeline idempotente multi-tenant para webhooks entrantes (Zernio y genérico).
 * Usa `service_role` porque los webhooks externos no tienen sesión de navegador.
 * Aplica:
 * 1. Idempotencia estricta sobre `webhook_events(provider, external_event_id)`.
 * 2. Resolución de tenant vía `channel_connections(provider, external_account_id)`.
 * 3. Regla híbrida de asignación (`by_property_then_manual`).
 */
export async function ingestInboundWebhookMessage(
  event: NormalizedInboundWebhookEvent
): Promise<IngestionResult> {
  const admin = createAdminSupabaseClient();

  // 1. Registro idempotente del evento en `webhook_events`
  const { data: webhookRow, error: webhookInsertError } = await admin
    .from("webhook_events")
    .insert({
      provider: event.provider,
      external_event_id: event.externalEventId,
      event_type: event.eventType,
      signature_valid: event.signatureValid,
      processing_status: "received",
      payload: event.rawPayload as unknown as NonNullJson,
    })
    .select("id")
    .single();

  if (webhookInsertError) {
    // 23505 = unique_violation -> ya fue recibido/procesado
    if (webhookInsertError.code === "23505") {
      return { ok: true, duplicate: true };
    }
    throw new Error(
      `No se pudo registrar webhook_events: ${webhookInsertError.message}`
    );
  }

  const webhookEventId = webhookRow.id;

  try {
    // 2. Resolver tenant desde `channel_connections`
    const { data: connection } = await admin
      .from("channel_connections")
      .select("id, organization_id, status")
      .eq("provider", event.provider)
      .eq("external_account_id", event.externalAccountId)
      .maybeSingle();

    if (!connection || connection.status !== "active") {
      await admin
        .from("webhook_events")
        .update({
          organization_id: connection?.organization_id ?? null,
          processing_status: "ignored",
          error_message: connection
            ? `Conexión de canal en estado "${connection.status}".`
            : `No existe channel_connection activa para ${event.provider}:${event.externalAccountId}.`,
          processed_at: new Date().toISOString(),
        })
        .eq("id", webhookEventId);

      return {
        ok: true,
        ignored: true,
        reason: "No existe una conexión activa para esta cuenta externa.",
      };
    }

    const organizationId = connection.organization_id;

    // 3. Resolver propiedad opcional si vino `propertyCodeOrId`
    let matchedPropertyId: string | null = null;
    let propertyAssignedAgentId: string | null = null;

    if (event.propertyCodeOrId?.trim()) {
      const needle = event.propertyCodeOrId.trim();
      const isUuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          needle
        );
      const { data: prop } = isUuid
        ? await admin
            .from("properties")
            .select("id, assigned_agent_id")
            .eq("organization_id", organizationId)
            .eq("id", needle)
            .is("deleted_at", null)
            .maybeSingle()
        : await admin
            .from("properties")
            .select("id, assigned_agent_id")
            .eq("organization_id", organizationId)
            .ilike("code", needle)
            .is("deleted_at", null)
            .maybeSingle();

      if (prop) {
        matchedPropertyId = prop.id;
        propertyAssignedAgentId = prop.assigned_agent_id;
      }
    }

    // 4. Buscar o crear contacto dentro del tenant
    let contactId: string | null = null;

    if (event.channel === "whatsapp") {
      const { data: existing } = await admin
        .from("contacts")
        .select("id")
        .eq("organization_id", organizationId)
        .eq("whatsapp_id", event.senderExternalId)
        .is("deleted_at", null)
        .maybeSingle();
      contactId = existing?.id ?? null;
    } else if (event.channel === "instagram") {
      const { data: existing } = await admin
        .from("contacts")
        .select("id")
        .eq("organization_id", organizationId)
        .eq("instagram_handle", event.senderExternalId)
        .is("deleted_at", null)
        .maybeSingle();
      contactId = existing?.id ?? null;
    } else if (event.channel === "messenger") {
      const { data: existing } = await admin
        .from("contacts")
        .select("id")
        .eq("organization_id", organizationId)
        .eq("messenger_psid", event.senderExternalId)
        .is("deleted_at", null)
        .maybeSingle();
      contactId = existing?.id ?? null;
    }

    if (!contactId && event.senderPhone) {
      const { data: existing } = await admin
        .from("contacts")
        .select("id")
        .eq("organization_id", organizationId)
        .eq("phone", event.senderPhone)
        .is("deleted_at", null)
        .maybeSingle();
      contactId = existing?.id ?? null;
    }

    if (!contactId) {
      const { data: createdContact, error: contactErr } = await admin
        .from("contacts")
        .insert({
          organization_id: organizationId,
          assigned_to: propertyAssignedAgentId,
          full_name: event.senderName || event.senderExternalId,
          phone:
            event.senderPhone ??
            (event.channel === "whatsapp" ? event.senderExternalId : null),
          email: event.senderEmail ?? null,
          whatsapp_id:
            event.channel === "whatsapp" ? event.senderExternalId : null,
          instagram_handle:
            event.channel === "instagram" ? event.senderExternalId : null,
          messenger_psid:
            event.channel === "messenger" ? event.senderExternalId : null,
          contact_roles: ["lead"],
          source_channel: event.channel,
          status: "active",
        })
        .select("id")
        .single();

      if (contactErr || !createdContact) {
        throw new Error(
          `No se pudo crear contacto entrante: ${contactErr?.message}`
        );
      }
      contactId = createdContact.id;
    }

    // 5. Buscar o crear conversación (`UNIQUE(organization_id, provider, external_thread_id)`)
    const { data: existingConv } = await admin
      .from("conversations")
      .select("id, unread_count, assigned_to, property_id, deal_id, ai_mode")
      .eq("organization_id", organizationId)
      .eq("provider", event.provider)
      .eq("external_thread_id", event.externalThreadId)
      .maybeSingle();

    const nowIso = new Date().toISOString();
    let conversationId = existingConv?.id ?? null;

    if (!conversationId) {
      const { data: createdConv, error: convErr } = await admin
        .from("conversations")
        .insert({
          organization_id: organizationId,
          channel_connection_id: connection.id,
          contact_id: contactId,
          property_id: matchedPropertyId,
          assigned_to: propertyAssignedAgentId, // Regla híbrida: agente de la propiedad o NULL
          channel: event.channel,
          provider: event.provider,
          external_thread_id: event.externalThreadId,
          ai_mode: "ai_active",
          status: "open",
          unread_count: 1,
          last_message_preview: event.body.slice(0, 180),
          last_message_at: nowIso,
        })
        .select("id")
        .single();

      if (convErr || !createdConv) {
        throw new Error(
          `No se pudo crear la conversación: ${convErr?.message}`
        );
      }
      conversationId = createdConv.id;
    } else {
      await admin
        .from("conversations")
        .update({
          status: "open",
          unread_count: (existingConv?.unread_count ?? 0) + 1,
          last_message_preview: event.body.slice(0, 180),
          last_message_at: nowIso,
          ...(matchedPropertyId && !existingConv?.property_id
            ? { property_id: matchedPropertyId }
            : {}),
          ...(propertyAssignedAgentId && !existingConv?.assigned_to
            ? { assigned_to: propertyAssignedAgentId }
            : {}),
        })
        .eq("id", conversationId)
        .eq("organization_id", organizationId);
    }

    // 6. Insertar mensaje (idempotente por external_message_id si viene provisto)
    const { data: messageRow, error: msgErr } = await admin
      .from("messages")
      .insert({
        organization_id: organizationId,
        conversation_id: conversationId,
        direction: "inbound",
        sender_type: "contact",
        sender_display_name: event.senderName || event.senderExternalId,
        content_type: "text",
        body: event.body,
        external_message_id: event.externalMessageId,
        delivery_status: "delivered",
        metadata: {
          provider: event.provider,
          channel: event.channel,
        },
      })
      .select("id")
      .single();

    if (msgErr && msgErr.code !== "23505") {
      throw new Error(`No se pudo insertar mensaje entrante: ${msgErr.message}`);
    }

    await recordAuditLog(
      {
        organizationId,
        actorType: "system",
        actorId: null,
        action: "message.inbound_received",
        entityType: "conversation",
        entityId: conversationId,
        metadata: {
          provider: event.provider,
          channel: event.channel,
          contact_id: contactId,
          property_id: matchedPropertyId,
          assigned_to:
            existingConv?.assigned_to ?? propertyAssignedAgentId ?? null,
        },
      },
      admin
    );

    await admin
      .from("webhook_events")
      .update({
        organization_id: organizationId,
        processing_status: "processed",
        processed_at: new Date().toISOString(),
      })
      .eq("id", webhookEventId)
      .eq("provider", event.provider);

    // Notificación Web Push PWA (degrada limpiamente si faltan claves VAPID)
    const assignedTarget = existingConv?.assigned_to ?? propertyAssignedAgentId;
    await sendOrganizationWebPush({
      organizationId,
      targetUserIds: assignedTarget ? [assignedTarget] : undefined,
      payload: {
        title: `Nuevo mensaje (${event.channel.toUpperCase()}) — ${event.senderName || event.senderExternalId}`,
        body: event.body.slice(0, 140),
        url: `/chat?conversationId=${conversationId}`,
      },
    }).catch(() => undefined);

    // Auto-respuesta acotada por Gest AI mientras la conversación siga en `ai_active`
    if (
      event.provider === "zernio" &&
      (event.channel === "whatsapp" ||
        event.channel === "instagram" ||
        event.channel === "messenger")
    ) {
      await maybeAutoReplyInboundConversation({
        organizationId,
        conversationId,
        channel: event.channel as ZernioSupportedChannel,
        externalAccountId: event.externalAccountId,
        recipientExternalId: event.senderExternalId,
        inboundBody: event.body,
      }).catch(() => undefined);
    }

    return {
      ok: true,
      organizationId,
      conversationId,
      messageId: messageRow?.id,
    };
  } catch (error) {
    await admin
      .from("webhook_events")
      .update({
        processing_status: "failed",
        error_message:
          error instanceof Error ? error.message.slice(0, 500) : "Error interno",
        processed_at: new Date().toISOString(),
      })
      .eq("id", webhookEventId);

    throw error;
  }
}
