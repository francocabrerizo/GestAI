import {
  classifyChatUrgencyFromMessage,
  mergeEscalatedUrgency,
  normalizeChatUrgency,
} from "@/features/chat/domain";
import { recordAuditLog } from "@/shared/audit";
import { maybeAutoReplyInboundConversation } from "@/shared/ai/inbound-responder";
import { createAdminSupabaseClient } from "@/shared/db/supabase-admin";
import { escapeSqlLikePattern } from "@/shared/db/tenant-guards";
import type { NonNullJson } from "@/shared/db/types";
import { fetchSafeRemoteBinary } from "@/shared/lib/safe-remote-fetch";
import { sendOrganizationWebPush } from "@/shared/notifications/push";
import { uploadAsset } from "@/shared/storage";
import type { ZernioSupportedChannel } from "./zernio";

export type MessagingProvider = "zernio" | "generic";
export type MessagingChannel =
  | "whatsapp"
  | "instagram"
  | "messenger"
  | "portal"
  | "telegram"
  | "sms";

export type MessageContentType =
  | "text"
  | "image"
  | "document"
  | "audio"
  | "template";

export type WebhookDeliveryStatus =
  | "queued"
  | "sent"
  | "delivered"
  | "read"
  | "failed";

const ALLOWED_INBOUND_MEDIA_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
  "application/pdf",
  "audio/ogg",
  "audio/mpeg",
  "audio/mp4",
  "audio/wav",
  "audio/aac",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);
const MAX_INBOUND_MEDIA_BYTES = 15 * 1024 * 1024; // 15 MB

const DELIVERY_STATUS_RANK: Record<WebhookDeliveryStatus, number> = {
  queued: 0,
  sent: 1,
  delivered: 2,
  read: 3,
  failed: 2,
};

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
  contentType?: MessageContentType;
  body: string;
  mediaUrl?: string | null;
  mediaMimeType?: string | null;
  mediaFileName?: string | null;
  propertyCodeOrId?: string | null;
  signatureValid: boolean;
  rawPayload: Record<string, unknown>;
}

export interface NormalizedWebhookDeliveryReceipt {
  provider: MessagingProvider;
  externalEventId: string;
  eventType: string;
  externalAccountId: string | null;
  externalMessageId: string | null;
  deliveryStatus: WebhookDeliveryStatus;
  signatureValid: boolean;
  rawPayload: Record<string, unknown>;
}

export type ParsedZernioWebhookEvent =
  | { kind: "message"; event: NormalizedInboundWebhookEvent }
  | { kind: "status"; receipt: NormalizedWebhookDeliveryReceipt }
  | { kind: "ignored"; reason: string };

export interface IngestionResult {
  ok: boolean;
  duplicate?: boolean;
  ignored?: boolean;
  reason?: string;
  organizationId?: string;
  conversationId?: string;
  messageId?: string;
  updatedStatus?: WebhookDeliveryStatus;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function pickString(...values: unknown[]): string {
  for (const val of values) {
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
    if (typeof val === "number" && Number.isFinite(val)) {
      return String(val);
    }
  }
  return "";
}

function normalizeZernioChannel(raw: unknown): MessagingChannel {
  const val = String(raw ?? "").toLowerCase();
  if (val === "instagram" || val === "ig") return "instagram";
  if (val === "messenger" || val === "fb" || val === "facebook") {
    return "messenger";
  }
  return "whatsapp";
}

function normalizeDeliveryStatusToken(
  raw: string
): WebhookDeliveryStatus | null {
  const lower = raw.trim().toLowerCase();
  if (!lower) return null;
  if (lower.includes("read") || lower.includes("seen")) return "read";
  if (lower.includes("deliver")) return "delivered";
  if (lower.includes("fail") || lower.includes("error") || lower.includes("undeliver")) {
    return "failed";
  }
  if (lower.includes("sent")) return "sent";
  if (lower.includes("queue")) return "queued";
  return null;
}

export function inferMessageContentType(params: {
  rawType?: string | null;
  mimeType?: string | null;
  hasMedia: boolean;
  fileName?: string | null;
}): MessageContentType {
  const raw = (params.rawType ?? "").trim().toLowerCase();
  const mime = (params.mimeType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  const ext = params.fileName?.split(".").pop()?.trim().toLowerCase() ?? "";

  if (raw === "template") return "template";
  if (
    raw === "image" ||
    raw === "photo" ||
    raw === "sticker" ||
    mime.startsWith("image/") ||
    ["jpg", "jpeg", "png", "webp", "avif", "gif"].includes(ext)
  ) {
    return "image";
  }
  if (
    raw === "audio" ||
    raw === "voice" ||
    raw === "ptt" ||
    mime.startsWith("audio/") ||
    ["ogg", "oga", "opus", "mp3", "m4a", "wav", "aac"].includes(ext)
  ) {
    return "audio";
  }
  if (
    raw === "document" ||
    raw === "file" ||
    raw === "pdf" ||
    raw === "video" ||
    mime === "application/pdf" ||
    mime.startsWith("application/") ||
    ["pdf", "doc", "docx", "xls", "xlsx"].includes(ext)
  ) {
    return "document";
  }
  if (params.hasMedia) {
    return "document";
  }
  return "text";
}

export function buildMessageDisplayPreview(
  body: string,
  contentType: MessageContentType,
  fileName?: string | null
): string {
  const clean = body.trim();
  if (clean) return clean.slice(0, 180);
  if (contentType === "image") return "[Imagen adjunta]";
  if (contentType === "audio") return "[Nota de voz / Audio]";
  if (contentType === "document") {
    return fileName ? `[Documento: ${fileName.slice(0, 80)}]` : "[Documento adjunto]";
  }
  if (contentType === "template") return "[Plantilla]";
  return "[Mensaje]";
}

function defaultExtensionForMime(mime: string, contentType: MessageContentType): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime === "image/avif") return "avif";
  if (mime === "image/gif") return "gif";
  if (mime === "application/pdf") return "pdf";
  if (mime === "audio/ogg") return "ogg";
  if (mime === "audio/mpeg") return "mp3";
  if (mime === "audio/mp4") return "m4a";
  if (mime === "audio/wav") return "wav";
  if (mime === "audio/aac") return "aac";
  if (contentType === "image") return "jpg";
  if (contentType === "audio") return "ogg";
  return "pdf";
}

/**
 * Normaliza un payload JSON de webhook Zernio soportando:
 * - Mensajes de texto planos.
 * - Mensajes multimedia (imagen, PDF/documento, audio/nota de voz) con o sin texto/caption.
 * - Eventos de recibo de entrega/lectura (`message.delivered`, `message.read`, `status`).
 * - Eventos informativos no accionables (p. ej. typing) devueltos como `ignored` con HTTP 200.
 */
export function parseZernioWebhookPayload(
  payload: Record<string, unknown>
): ParsedZernioWebhookEvent {
  const eventType = pickString(
    payload.event_type,
    payload.event,
    payload.type,
    "message.inbound"
  );
  const eventTypeLower = eventType.toLowerCase();

  const mediaObj = asRecord(payload.media) ?? asRecord(payload.attachment);
  const attachmentsArr = Array.isArray(payload.attachments)
    ? payload.attachments
    : Array.isArray(payload.media)
      ? payload.media
      : [];
  const firstAttachment = asRecord(attachmentsArr[0]);

  const mediaUrl =
    pickString(
      payload.media_url,
      payload.attachment_url,
      payload.file_url,
      payload.image_url,
      payload.audio_url,
      payload.document_url,
      mediaObj?.url,
      mediaObj?.media_url,
      firstAttachment?.url,
      firstAttachment?.media_url
    ) || null;

  const mediaMimeType =
    pickString(
      payload.media_mime_type,
      payload.mime_type,
      payload.content_mime_type,
      mediaObj?.mime_type,
      mediaObj?.content_type,
      firstAttachment?.mime_type,
      firstAttachment?.content_type
    ) || null;

  const mediaFileName =
    pickString(
      payload.media_file_name,
      payload.filename,
      payload.file_name,
      mediaObj?.filename,
      mediaObj?.file_name,
      firstAttachment?.filename,
      firstAttachment?.file_name
    ) || null;

  const body = pickString(
    payload.text,
    payload.body,
    payload.caption,
    typeof payload.message === "string" ? payload.message : "",
    mediaObj?.caption,
    firstAttachment?.caption
  );

  const explicitMessageType = pickString(
    payload.content_type,
    payload.message_type,
    payload.media_type,
    mediaObj?.type,
    firstAttachment?.type
  );

  const rawStatus = pickString(
    payload.delivery_status,
    payload.message_status,
    payload.status
  );

  const isStatusEvent =
    eventTypeLower.includes("delivered") ||
    eventTypeLower.includes("read") ||
    eventTypeLower.includes("status") ||
    eventTypeLower.includes("receipt") ||
    eventTypeLower.includes("ack") ||
    (Boolean(rawStatus) && !body && !mediaUrl);

  const externalAccountId = pickString(
    payload.account_id,
    payload.external_account_id,
    payload.channel_id
  );
  const externalMessageId =
    pickString(payload.message_id, payload.external_message_id) || null;
  const externalEventId =
    pickString(payload.event_id, payload.id, externalMessageId) ||
    `${eventTypeLower}:${externalAccountId || "unknown"}:${externalMessageId || Date.now()}`;

  if (isStatusEvent) {
    const resolvedStatus =
      normalizeDeliveryStatusToken(rawStatus) ??
      normalizeDeliveryStatusToken(eventTypeLower);

    if (!resolvedStatus) {
      return {
        kind: "ignored",
        reason: `Evento de estado "${eventType}" sin estado de entrega reconocido.`,
      };
    }

    return {
      kind: "status",
      receipt: {
        provider: "zernio",
        externalEventId,
        eventType,
        externalAccountId: externalAccountId || null,
        externalMessageId,
        deliveryStatus: resolvedStatus,
        signatureValid: true,
        rawPayload: payload,
      },
    };
  }

  const senderExternalId = pickString(
    payload.from,
    payload.sender_id,
    payload.contact_id
  );

  if (!externalAccountId || !senderExternalId) {
    return {
      kind: "ignored",
      reason: `Evento "${eventType}" sin account_id o remitente identificable.`,
    };
  }

  const hasMediaHint =
    Boolean(mediaUrl) ||
    Boolean(mediaMimeType) ||
    ["image", "photo", "sticker", "document", "file", "pdf", "audio", "voice", "ptt", "video"].includes(
      explicitMessageType.toLowerCase()
    );

  if (!body && !hasMediaHint) {
    return {
      kind: "ignored",
      reason: `Evento "${eventType}" sin texto ni adjunto multimedia.`,
    };
  }

  const contentType = inferMessageContentType({
    rawType: explicitMessageType,
    mimeType: mediaMimeType,
    hasMedia: hasMediaHint,
    fileName: mediaFileName,
  });

  const channel = normalizeZernioChannel(payload.channel);
  const externalThreadId = pickString(
    payload.thread_id,
    payload.conversation_id,
    `${channel}:${senderExternalId}`
  );

  return {
    kind: "message",
    event: {
      provider: "zernio",
      channel,
      externalEventId,
      eventType,
      externalAccountId,
      externalThreadId,
      externalMessageId: externalMessageId ?? externalEventId,
      senderExternalId,
      senderName: pickString(
        payload.sender_name,
        payload.contact_name,
        senderExternalId
      ),
      senderPhone: pickString(payload.phone) || null,
      senderEmail: pickString(payload.email) || null,
      contentType,
      body,
      mediaUrl,
      mediaMimeType,
      mediaFileName,
      propertyCodeOrId:
        pickString(payload.property_code, payload.property_id) || null,
      signatureValid: true,
      rawPayload: payload,
    },
  };
}

/**
 * Procesa recibos de entrega/lectura (`delivered`, `read`, `sent`, `failed`)
 * de forma idempotente devolviendo siempre HTTP 200.
 */
export async function ingestWebhookDeliveryReceipt(
  receipt: NormalizedWebhookDeliveryReceipt
): Promise<IngestionResult> {
  const admin = createAdminSupabaseClient();

  const { data: webhookRow, error: webhookInsertError } = await admin
    .from("webhook_events")
    .insert({
      provider: receipt.provider,
      external_event_id: receipt.externalEventId,
      event_type: receipt.eventType,
      signature_valid: receipt.signatureValid,
      processing_status: "received",
      payload: receipt.rawPayload as unknown as NonNullJson,
    })
    .select("id")
    .single();

  if (webhookInsertError) {
    if (webhookInsertError.code === "23505") {
      return { ok: true, duplicate: true };
    }
    throw new Error(
      `No se pudo registrar recibo en webhook_events: ${webhookInsertError.message}`
    );
  }

  const webhookEventId = webhookRow.id;

  try {
    if (!receipt.externalAccountId) {
      await admin
        .from("webhook_events")
        .update({
          processing_status: "ignored",
          error_message:
            "Recibo de estado sin account_id; se ignora para preservar aislamiento multi-tenant.",
          processed_at: new Date().toISOString(),
        })
        .eq("id", webhookEventId);
      return { ok: true, ignored: true, reason: "Recibo sin account_id." };
    }

    const { data: connection } = await admin
      .from("channel_connections")
      .select("organization_id, status")
      .eq("provider", receipt.provider)
      .eq("external_account_id", receipt.externalAccountId)
      .maybeSingle();

    if (!connection || connection.status !== "active") {
      await admin
        .from("webhook_events")
        .update({
          organization_id: connection?.organization_id ?? null,
          processing_status: "ignored",
          error_message: connection
            ? `Conexión de canal en estado "${connection.status}".`
            : `No existe channel_connection activa para ${receipt.provider}:${receipt.externalAccountId}.`,
          processed_at: new Date().toISOString(),
        })
        .eq("id", webhookEventId);
      return {
        ok: true,
        ignored: true,
        reason: "No existe conexión activa para esta cuenta externa.",
      };
    }

    const organizationId = connection.organization_id;

    if (!receipt.externalMessageId) {
      await admin
        .from("webhook_events")
        .update({
          organization_id: organizationId,
          processing_status: "ignored",
          error_message: "Recibo de estado sin external_message_id.",
          processed_at: new Date().toISOString(),
        })
        .eq("id", webhookEventId);
      return { ok: true, ignored: true, reason: "Recibo sin message_id." };
    }

    const { data: existingMsg } = await admin
      .from("messages")
      .select("id, organization_id, delivery_status")
      .eq("organization_id", organizationId)
      .eq("external_message_id", receipt.externalMessageId)
      .limit(1)
      .maybeSingle();

    if (!existingMsg) {
      await admin
        .from("webhook_events")
        .update({
          organization_id: organizationId,
          processing_status: "ignored",
          error_message: `Mensaje ${receipt.externalMessageId} no encontrado para actualizar estado.`,
          processed_at: new Date().toISOString(),
        })
        .eq("id", webhookEventId);
      return { ok: true, ignored: true, reason: "Mensaje aún no registrado." };
    }

    const currentStatus =
      normalizeDeliveryStatusToken(existingMsg.delivery_status) ?? "sent";
    const shouldUpdate =
      receipt.deliveryStatus === "failed" ||
      DELIVERY_STATUS_RANK[receipt.deliveryStatus] >=
        DELIVERY_STATUS_RANK[currentStatus];

    if (shouldUpdate && existingMsg.delivery_status !== receipt.deliveryStatus) {
      await admin
        .from("messages")
        .update({ delivery_status: receipt.deliveryStatus })
        .eq("id", existingMsg.id)
        .eq("organization_id", existingMsg.organization_id);
    }

    await admin
      .from("webhook_events")
      .update({
        organization_id: existingMsg.organization_id,
        processing_status: "processed",
        processed_at: new Date().toISOString(),
      })
      .eq("id", webhookEventId);

    return {
      ok: true,
      organizationId: existingMsg.organization_id,
      messageId: existingMsg.id,
      updatedStatus: receipt.deliveryStatus,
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

/**
 * Pipeline idempotente multi-tenant para webhooks entrantes (Zernio y genérico).
 * Usa `service_role` porque los webhooks externos no tienen sesión de navegador.
 * Aplica:
 * 1. Idempotencia estricta sobre `webhook_events(provider, external_event_id)`.
 * 2. Resolución de tenant vía `channel_connections(provider, external_account_id)`.
 * 3. Regla híbrida de asignación (`by_property_then_manual`).
 * 4. Persistencia segura de adjuntos multimedia en Storage privado (`media_storage_path`).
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
            .ilike("code", escapeSqlLikePattern(needle))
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

    // 5. Descargar y persistir adjunto multimedia en Storage privado (sin romper webhook si falla)
    const contentType: MessageContentType =
      event.contentType ??
      inferMessageContentType({
        mimeType: event.mediaMimeType,
        hasMedia: Boolean(event.mediaUrl),
        fileName: event.mediaFileName,
      });

    let mediaStoragePath: string | null = null;
    let resolvedMediaMime: string | null = event.mediaMimeType ?? null;
    let resolvedMediaFileName: string | null = event.mediaFileName ?? null;
    let mediaDownloadError: string | null = null;

    if (event.mediaUrl) {
      try {
        const fetched = await fetchSafeRemoteBinary(event.mediaUrl, {
          allowedMimeTypes: ALLOWED_INBOUND_MEDIA_MIMES,
          maxBytes: MAX_INBOUND_MEDIA_BYTES,
          timeoutMs: 12_000,
          maxRedirects: 2,
          explicitMimeType: event.mediaMimeType ?? null,
          fallbackFileName: event.mediaFileName ?? null,
        });

        resolvedMediaMime = fetched.mimeType;
        resolvedMediaFileName =
          event.mediaFileName?.trim() ||
          fetched.fileName ||
          `adjunto-${contentType}.${defaultExtensionForMime(fetched.mimeType, contentType)}`;

        const uploaded = await uploadAsset({
          organizationId,
          folder: "inbox-media",
          fileName: resolvedMediaFileName,
          fileBody: fetched.bytes,
          contentType: fetched.mimeType,
        });
        mediaStoragePath = uploaded.storagePath;
      } catch (err) {
        mediaDownloadError =
          err instanceof Error
            ? err.message.slice(0, 240)
            : "No se pudo descargar el adjunto remoto.";
      }
    }

    const previewText = buildMessageDisplayPreview(
      event.body,
      contentType,
      resolvedMediaFileName
    );
    const persistedBody = event.body.trim() || previewText;

    // 6. Buscar o crear conversación (`UNIQUE(organization_id, provider, external_thread_id)`)
    const { data: existingConv } = await admin
      .from("conversations")
      .select(
        "id, unread_count, assigned_to, property_id, deal_id, ai_mode, ai_urgency"
      )
      .eq("organization_id", organizationId)
      .eq("provider", event.provider)
      .eq("external_thread_id", event.externalThreadId)
      .maybeSingle();

    const inferredUrgency = classifyChatUrgencyFromMessage(persistedBody);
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
          ai_urgency: inferredUrgency.urgency,
          ai_urgency_reason: inferredUrgency.reason,
          status: "open",
          unread_count: 1,
          last_message_preview: previewText,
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
      const mergedUrgency = mergeEscalatedUrgency(
        normalizeChatUrgency(existingConv?.ai_urgency),
        inferredUrgency.urgency
      );
      await admin
        .from("conversations")
        .update({
          status: "open",
          unread_count: (existingConv?.unread_count ?? 0) + 1,
          last_message_preview: previewText,
          last_message_at: nowIso,
          ai_urgency: mergedUrgency,
          ...(inferredUrgency.reason &&
          mergedUrgency === inferredUrgency.urgency
            ? { ai_urgency_reason: inferredUrgency.reason }
            : {}),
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

    // 7. Insertar mensaje (idempotente por external_message_id si viene provisto)
    const { data: messageRow, error: msgErr } = await admin
      .from("messages")
      .insert({
        organization_id: organizationId,
        conversation_id: conversationId,
        direction: "inbound",
        sender_type: "contact",
        sender_display_name: event.senderName || event.senderExternalId,
        content_type: contentType,
        body: persistedBody,
        media_storage_path: mediaStoragePath,
        external_message_id: event.externalMessageId,
        delivery_status: "delivered",
        metadata: {
          provider: event.provider,
          channel: event.channel,
          content_type: contentType,
          ...(resolvedMediaMime ? { media_mime_type: resolvedMediaMime } : {}),
          ...(resolvedMediaFileName
            ? { media_file_name: resolvedMediaFileName }
            : {}),
          ...(event.mediaUrl ? { has_remote_media: true } : {}),
          ...(mediaDownloadError
            ? { media_download_error: mediaDownloadError }
            : {}),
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
          content_type: contentType,
          has_media: Boolean(mediaStoragePath || event.mediaUrl),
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
        body: previewText.slice(0, 140),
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
        inboundBody: persistedBody,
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
