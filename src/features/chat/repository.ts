import { recordAuditLog } from "@/shared/audit";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import { assertOrganizationReferences } from "@/shared/db/tenant-guards";
import { normalizeCurrency } from "@/shared/db/types";
import {
  getOrgTodayIsoDate,
  localDateTimeToUtcIso,
} from "@/shared/lib/dates";
import {
  isZernioConfigured,
  isZernioWebhookSecretConfigured,
  sendZernioOutboundMessage,
  type ZernioSupportedChannel,
} from "@/shared/messaging/zernio";
import { getSignedAssetUrl } from "@/shared/storage";
import {
  computeAwaitingReplySince,
  normalizeChatAiMode,
  normalizeChatChannel,
  normalizeChatContentType,
  normalizeChatUrgency,
  normalizeDeliveryStatus,
  sortConversationsFifo,
  type ChannelConnectionView,
  type ChatAiMode,
  type ChatChannel,
  type ChatConversationItem,
  type ChatMessageItem,
  type ChatUrgency,
  type ChatWorkspaceData,
} from "./domain";

const INITIAL_MESSAGES_BATCH_LIMIT = 1000;
const THREAD_MESSAGES_LIMIT = 150;

function extractMediaFileName(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return null;
  }
  const raw = (metadata as Record<string, unknown>).media_file_name;
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

function mapMessageRowToItem(msg: {
  id: string;
  conversation_id: string;
  direction: string;
  sender_type: string;
  sender_display_name: string | null;
  content_type: string;
  media_storage_path: string | null;
  body: string | null;
  delivery_status: string;
  metadata: unknown;
  created_at: string;
}): ChatMessageItem {
  return {
    id: msg.id,
    conversationId: msg.conversation_id,
    direction: msg.direction === "inbound" ? "inbound" : "outbound",
    senderType:
      msg.sender_type === "contact" ||
      msg.sender_type === "user" ||
      msg.sender_type === "ai_agent" ||
      msg.sender_type === "system"
        ? msg.sender_type
        : "system",
    senderDisplayName:
      msg.sender_display_name ??
      (msg.sender_type === "ai_agent" ? "Gest AI" : "Sistema"),
    contentType: normalizeChatContentType(msg.content_type),
    hasMedia: Boolean(msg.media_storage_path),
    mediaFileName: extractMediaFileName(msg.metadata),
    body: msg.body ?? "",
    deliveryStatus: normalizeDeliveryStatus(msg.delivery_status),
    createdAt: msg.created_at,
  };
}

export async function getChatWorkspaceData(params: {
  organizationId: string;
  canWrite: boolean;
  canManageChannels: boolean;
  canWriteCalendar: boolean;
  timezone: string;
}): Promise<ChatWorkspaceData> {
  const supabase = await createServerSupabaseClient();

  const [
    conversationsRes,
    messagesRes,
    contactsRes,
    propertiesRes,
    membersRes,
    connectionsRes,
  ] = await Promise.all([
    supabase
      .from("conversations")
      .select("*")
      .eq("organization_id", params.organizationId)
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(120),
    supabase
      .from("messages")
      .select("*")
      .eq("organization_id", params.organizationId)
      .order("created_at", { ascending: false })
      .limit(INITIAL_MESSAGES_BATCH_LIMIT),
    supabase
      .from("contacts")
      .select(
        "id, full_name, phone, email, source_channel, budget_min, budget_max, currency, tags, contact_roles, notes"
      )
      .eq("organization_id", params.organizationId)
      .is("deleted_at", null)
      .order("full_name", { ascending: true }),
    supabase
      .from("properties")
      .select("id, title, code")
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
    params.canManageChannels
      ? supabase
          .from("channel_connections")
          .select("*")
          .eq("organization_id", params.organizationId)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (conversationsRes.error) {
    throw new Error(
      `Error al cargar conversaciones: ${conversationsRes.error.message}`
    );
  }

  const contactMap = new Map(
    (contactsRes.data ?? []).map((c) => [c.id, c])
  );
  const propertyMap = new Map(
    (propertiesRes.data ?? []).map((p) => [p.id, p])
  );

  const agentMap = new Map<string, { fullName: string; email: string }>();
  for (const m of membersRes.data ?? []) {
    const u = Array.isArray(m.users) ? m.users[0] : m.users;
    if (u) {
      agentMap.set(u.id, { fullName: u.full_name, email: u.email });
    }
  }

  const messagesByConversation = new Map<string, ChatMessageItem[]>();
  // Revertir los últimos N mensajes traídos en orden DESC para renderizar cronológicamente
  const chronologicalMessages = [...(messagesRes.data ?? [])].reverse();
  for (const msg of chronologicalMessages) {
    const list = messagesByConversation.get(msg.conversation_id) ?? [];
    list.push(mapMessageRowToItem(msg));
    messagesByConversation.set(msg.conversation_id, list);
  }

  const conversations: ChatConversationItem[] = [];
  for (const row of conversationsRes.data ?? []) {
    const contact = contactMap.get(row.contact_id);
    if (!contact) continue;
    const property = row.property_id
      ? propertyMap.get(row.property_id)
      : undefined;
    const agent = row.assigned_to ? agentMap.get(row.assigned_to) : undefined;

    const threadMessages = messagesByConversation.get(row.id) ?? [];
    conversations.push({
      id: row.id,
      channel: normalizeChatChannel(row.channel),
      provider: row.provider === "generic" ? "generic" : "zernio",
      externalThreadId: row.external_thread_id,
      aiMode: normalizeChatAiMode(row.ai_mode),
      aiUrgency: normalizeChatUrgency(row.ai_urgency),
      aiUrgencyReason: row.ai_urgency_reason ?? null,
      awaitingReplySince: computeAwaitingReplySince({
        status: row.status,
        unreadCount: row.unread_count,
        lastMessageAt: row.last_message_at,
        messages: threadMessages,
      }),
      status: row.status,
      unreadCount: row.unread_count,
      lastMessagePreview: row.last_message_preview,
      lastMessageAt: row.last_message_at,
      aiSuggestedReply: row.ai_suggested_reply,
      assignedTo: row.assigned_to,
      assignedAgentName: agent?.fullName ?? null,
      propertyId: row.property_id,
      propertyTitle: property?.title ?? null,
      propertyCode: property?.code ?? null,
      dealId: row.deal_id,
      contact: {
        id: contact.id,
        fullName: contact.full_name,
        phone: contact.phone,
        email: contact.email,
        sourceChannel: contact.source_channel,
        budgetMin:
          contact.budget_min !== null ? Number(contact.budget_min) : null,
        budgetMax:
          contact.budget_max !== null ? Number(contact.budget_max) : null,
        currency: normalizeCurrency(contact.currency),
        tags: contact.tags ?? [],
        roles: contact.contact_roles ?? ["lead"],
        notes: contact.notes,
      },
      messages: threadMessages,
    });
  }

  const orderedConversations = sortConversationsFifo(conversations);

  const channelConnections: ChannelConnectionView[] = (
    connectionsRes.data ?? []
  ).map((conn) => ({
    id: conn.id,
    provider: conn.provider === "generic" ? "generic" : "zernio",
    channel: normalizeChatChannel(conn.channel),
    externalAccountId: conn.external_account_id,
    displayName: conn.display_name,
    status:
      conn.status === "paused" || conn.status === "disconnected"
        ? conn.status
        : "active",
    createdAt: conn.created_at,
  }));

  return {
    conversations: orderedConversations,
    channelConnections,
    contacts: (contactsRes.data ?? []).map((c) => ({
      id: c.id,
      label: c.full_name,
      secondary: c.phone ?? c.email,
    })),
    properties: (propertiesRes.data ?? []).map((p) => ({
      id: p.id,
      label: p.code ? `[${p.code}] ${p.title}` : p.title,
    })),
    agents: Array.from(agentMap.entries()).map(([id, a]) => ({
      id,
      label: a.fullName,
      secondary: a.email,
    })),
    zernioConfigured: isZernioConfigured(),
    zernioWebhookConfigured: isZernioWebhookSecretConfigured(),
    canWrite: params.canWrite,
    canManageChannels: params.canManageChannels,
    canWriteCalendar: params.canWriteCalendar,
    organizationTimezone: params.timezone,
    todayIso: getOrgTodayIsoDate(params.timezone),
  };
}

export async function createConversationRecord(params: {
  organizationId: string;
  actorUserId: string;
  actorName: string;
  contactId: string;
  channel: ChatChannel;
  propertyId?: string;
  dealId?: string;
  initialMessage?: string;
}): Promise<{ conversationId: string; deliveryNotice?: string }> {
  const supabase = await createServerSupabaseClient();

  const { data: contact, error: contactErr } = await supabase
    .from("contacts")
    .select("id, full_name, phone, whatsapp_id, instagram_handle, messenger_psid")
    .eq("id", params.contactId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .single();

  if (contactErr || !contact) {
    throw new Error("Contacto no encontrado en la organización.");
  }

  await assertOrganizationReferences(supabase, params.organizationId, {
    propertyId: params.propertyId ?? null,
    dealId: params.dealId ?? null,
  });

  const provider: "zernio" | "generic" =
    params.channel === "whatsapp" ||
    params.channel === "instagram" ||
    params.channel === "messenger"
      ? "zernio"
      : "generic";

  const externalTarget =
    (params.channel === "whatsapp" && (contact.whatsapp_id || contact.phone)) ||
    (params.channel === "instagram" && contact.instagram_handle) ||
    (params.channel === "messenger" && contact.messenger_psid) ||
    contact.phone ||
    contact.id;

  const externalThreadId = `${params.channel}:${externalTarget}`;

  // Regla híbrida: si la propiedad tiene agente asignado, lo hereda; si no, queda en cola sin asignar (null)
  let assignedTo: string | null = null;
  if (params.propertyId) {
    const { data: prop } = await supabase
      .from("properties")
      .select("assigned_agent_id")
      .eq("id", params.propertyId)
      .eq("organization_id", params.organizationId)
      .is("deleted_at", null)
      .maybeSingle();
    assignedTo = prop?.assigned_agent_id ?? null;
  }

  // Reusar conversación si ya existe para este thread
  const { data: existing } = await supabase
    .from("conversations")
    .select("id")
    .eq("organization_id", params.organizationId)
    .eq("provider", provider)
    .eq("external_thread_id", externalThreadId)
    .maybeSingle();

  let conversationId = existing?.id;

  if (!conversationId) {
    const { data: conn } = await supabase
      .from("channel_connections")
      .select("id")
      .eq("organization_id", params.organizationId)
      .eq("provider", provider)
      .eq("channel", params.channel)
      .eq("status", "active")
      .limit(1)
      .maybeSingle();

    const { data: created, error: convErr } = await supabase
      .from("conversations")
      .insert({
        organization_id: params.organizationId,
        channel_connection_id: conn?.id ?? null,
        contact_id: contact.id,
        property_id: params.propertyId ?? null,
        deal_id: params.dealId ?? null,
        assigned_to: assignedTo,
        channel: params.channel,
        provider,
        external_thread_id: externalThreadId,
        ai_mode: "ai_active",
        status: "open",
        unread_count: 0,
      })
      .select("id")
      .single();

    if (convErr || !created) {
      throw new Error(
        `No se pudo abrir la conversación: ${convErr?.message ?? "error"}`
      );
    }

    conversationId = created.id;

    await recordAuditLog(
      {
        organizationId: params.organizationId,
        actorType: "user",
        actorId: params.actorUserId,
        action: "conversation.created",
        entityType: "conversation",
        entityId: conversationId,
        metadata: {
          contact_id: contact.id,
          channel: params.channel,
          property_id: params.propertyId ?? null,
        },
      },
      supabase
    );
  }

  let deliveryNotice: string | undefined;
  if (params.initialMessage?.trim()) {
    const sent = await sendConversationMessageRecord({
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorName: params.actorName,
      conversationId,
      body: params.initialMessage.trim(),
    });
    deliveryNotice = sent.deliveryNotice;
  }

  return { conversationId, deliveryNotice };
}

export async function sendConversationMessageRecord(params: {
  organizationId: string;
  actorUserId: string;
  actorName: string;
  conversationId: string;
  body: string;
}): Promise<{ message: ChatMessageItem; deliveryNotice?: string }> {
  const supabase = await createServerSupabaseClient();

  const { data: conv, error: convErr } = await supabase
    .from("conversations")
    .select(
      "id, channel, provider, external_thread_id, channel_connection_id, contact_id"
    )
    .eq("id", params.conversationId)
    .eq("organization_id", params.organizationId)
    .single();

  if (convErr || !conv) {
    throw new Error("Conversación no encontrada en tu organización.");
  }

  const [{ data: contact }, { data: connection }] = await Promise.all([
    supabase
      .from("contacts")
      .select("phone, whatsapp_id, instagram_handle, messenger_psid")
      .eq("id", conv.contact_id)
      .eq("organization_id", params.organizationId)
      .maybeSingle(),
    conv.channel_connection_id
      ? supabase
          .from("channel_connections")
          .select("external_account_id")
          .eq("id", conv.channel_connection_id)
          .eq("organization_id", params.organizationId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  let deliveryStatus: "queued" | "sent" | "failed" = "queued";
  let externalMessageId: string | null = null;
  let deliveryNotice: string | undefined;

  const isZernioChannel =
    conv.provider === "zernio" &&
    (conv.channel === "whatsapp" ||
      conv.channel === "instagram" ||
      conv.channel === "messenger");

  if (isZernioChannel) {
    const recipient =
      (conv.channel === "whatsapp" && (contact?.whatsapp_id || contact?.phone)) ||
      (conv.channel === "instagram" && contact?.instagram_handle) ||
      (conv.channel === "messenger" && contact?.messenger_psid) ||
      contact?.phone ||
      conv.external_thread_id.split(":")[1] ||
      conv.external_thread_id;

    const dispatch = await sendZernioOutboundMessage({
      organizationId: params.organizationId,
      channel: conv.channel as ZernioSupportedChannel,
      externalAccountId: connection?.external_account_id ?? null,
      recipientExternalId: recipient,
      body: params.body,
      metadata: {
        conversation_id: conv.id,
        sender_user_id: params.actorUserId,
      },
    });

    if (dispatch.ok) {
      deliveryStatus = "sent";
      externalMessageId = dispatch.externalMessageId ?? null;
    } else if (!dispatch.configured) {
      deliveryStatus = "queued";
      deliveryNotice = dispatch.error;
    } else {
      deliveryStatus = "failed";
      deliveryNotice = dispatch.error;
    }
  } else {
    deliveryStatus = "queued";
    deliveryNotice =
      "Canal genérico: mensaje guardado en historial del CRM (requiere conector saliente específico para despacho externo).";
  }

  const nowIso = new Date().toISOString();

  const { data: msgRow, error: msgErr } = await supabase
    .from("messages")
    .insert({
      organization_id: params.organizationId,
      conversation_id: conv.id,
      direction: "outbound",
      sender_type: "user",
      sender_user_id: params.actorUserId,
      sender_display_name: params.actorName,
      content_type: "text",
      body: params.body,
      external_message_id: externalMessageId,
      delivery_status: deliveryStatus,
      metadata: {
        provider: conv.provider,
        channel: conv.channel,
        ...(deliveryNotice ? { delivery_notice: deliveryNotice } : {}),
      },
    })
    .select("*")
    .single();

  if (msgErr || !msgRow) {
    throw new Error(
      `No se pudo guardar el mensaje: ${msgErr?.message ?? "sin datos"}`
    );
  }

  await supabase
    .from("conversations")
    .update({
      last_message_preview: params.body.slice(0, 180),
      last_message_at: nowIso,
      unread_count: 0,
    })
    .eq("id", conv.id)
    .eq("organization_id", params.organizationId);

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "message.outbound_sent",
      entityType: "conversation",
      entityId: conv.id,
      metadata: {
        channel: conv.channel,
        delivery_status: deliveryStatus,
      },
    },
    supabase
  );

  return {
    message: {
      id: msgRow.id,
      conversationId: msgRow.conversation_id,
      direction: "outbound",
      senderType: "user",
      senderDisplayName: params.actorName,
      contentType: "text",
      hasMedia: false,
      mediaFileName: null,
      body: msgRow.body ?? params.body,
      deliveryStatus: normalizeDeliveryStatus(msgRow.delivery_status),
      createdAt: msgRow.created_at,
    },
    deliveryNotice,
  };
}

export async function listConversationRecentMessages(params: {
  organizationId: string;
  conversationId: string;
  limit?: number;
}): Promise<ChatMessageItem[]> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("messages")
    .select("*")
    .eq("organization_id", params.organizationId)
    .eq("conversation_id", params.conversationId)
    .order("created_at", { ascending: false })
    .limit(params.limit ?? THREAD_MESSAGES_LIMIT);

  if (error) {
    throw new Error(`No se pudieron cargar los mensajes del hilo: ${error.message}`);
  }

  return [...(data ?? [])].reverse().map(mapMessageRowToItem);
}

export async function getChatLiveInboxSnapshot(params: {
  organizationId: string;
  activeConversationId?: string | null;
}): Promise<{
  conversations: ChatConversationItem[];
  activeMessages: ChatMessageItem[] | null;
}> {
  const supabase = await createServerSupabaseClient();

  const [
    conversationsRes,
    activeMessages,
    recentDirectionsRes,
    contactsRes,
    propertiesRes,
    membersRes,
  ] = await Promise.all([
    supabase
      .from("conversations")
      .select("*")
      .eq("organization_id", params.organizationId)
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(120),
    params.activeConversationId
      ? listConversationRecentMessages({
          organizationId: params.organizationId,
          conversationId: params.activeConversationId,
          limit: THREAD_MESSAGES_LIMIT,
        })
      : Promise.resolve(null),
    supabase
      .from("messages")
      .select("conversation_id, direction, created_at")
      .eq("organization_id", params.organizationId)
      .order("created_at", { ascending: false })
      .limit(600),
    supabase
      .from("contacts")
      .select(
        "id, full_name, phone, email, source_channel, budget_min, budget_max, currency, tags, contact_roles, notes"
      )
      .eq("organization_id", params.organizationId)
      .is("deleted_at", null),
    supabase
      .from("properties")
      .select("id, title, code")
      .eq("organization_id", params.organizationId)
      .is("deleted_at", null),
    supabase
      .from("organization_members")
      .select(
        "user_id, is_active, users!organization_members_user_id_fkey(id, full_name, email)"
      )
      .eq("organization_id", params.organizationId)
      .eq("is_active", true),
  ]);

  if (conversationsRes.error) {
    throw new Error(
      `No se pudo actualizar el Inbox: ${conversationsRes.error.message}`
    );
  }

  const contactMap = new Map(
    (contactsRes.data ?? []).map((c) => [c.id, c])
  );
  const propertyMap = new Map(
    (propertiesRes.data ?? []).map((p) => [p.id, p])
  );
  const agentMap = new Map<string, { fullName: string }>();
  for (const m of membersRes.data ?? []) {
    const u = Array.isArray(m.users) ? m.users[0] : m.users;
    if (u) agentMap.set(u.id, { fullName: u.full_name });
  }

  const recentDirectionsByConv = new Map<
    string,
    Array<{ direction: "inbound" | "outbound"; createdAt: string }>
  >();
  for (const m of [...(recentDirectionsRes.data ?? [])].reverse()) {
    const list = recentDirectionsByConv.get(m.conversation_id) ?? [];
    list.push({
      direction: m.direction === "inbound" ? "inbound" : "outbound",
      createdAt: m.created_at,
    });
    recentDirectionsByConv.set(m.conversation_id, list);
  }

  const conversations: ChatConversationItem[] = [];
  for (const row of conversationsRes.data ?? []) {
    const contact = contactMap.get(row.contact_id);
    if (!contact) continue;
    const property = row.property_id
      ? propertyMap.get(row.property_id)
      : undefined;
    const agent = row.assigned_to ? agentMap.get(row.assigned_to) : undefined;

    const threadMsgs =
      params.activeConversationId && row.id === params.activeConversationId
        ? (activeMessages ?? [])
        : [];
    const fifoSourceMessages =
      threadMsgs.length > 0
        ? threadMsgs
        : (recentDirectionsByConv.get(row.id) ?? []);
    conversations.push({
      id: row.id,
      channel: normalizeChatChannel(row.channel),
      provider: row.provider === "generic" ? "generic" : "zernio",
      externalThreadId: row.external_thread_id,
      aiMode: normalizeChatAiMode(row.ai_mode),
      aiUrgency: normalizeChatUrgency(row.ai_urgency),
      aiUrgencyReason: row.ai_urgency_reason ?? null,
      awaitingReplySince: computeAwaitingReplySince({
        status: row.status,
        unreadCount: row.unread_count,
        lastMessageAt: row.last_message_at,
        messages: fifoSourceMessages,
      }),
      status: row.status,
      unreadCount: row.unread_count,
      lastMessagePreview: row.last_message_preview,
      lastMessageAt: row.last_message_at,
      aiSuggestedReply: row.ai_suggested_reply,
      assignedTo: row.assigned_to,
      assignedAgentName: agent?.fullName ?? null,
      propertyId: row.property_id,
      propertyTitle: property?.title ?? null,
      propertyCode: property?.code ?? null,
      dealId: row.deal_id,
      contact: {
        id: contact.id,
        fullName: contact.full_name,
        phone: contact.phone,
        email: contact.email,
        sourceChannel: contact.source_channel,
        budgetMin:
          contact.budget_min !== null ? Number(contact.budget_min) : null,
        budgetMax:
          contact.budget_max !== null ? Number(contact.budget_max) : null,
        currency: normalizeCurrency(contact.currency),
        tags: contact.tags ?? [],
        roles: contact.contact_roles ?? ["lead"],
        notes: contact.notes,
      },
      messages: threadMsgs,
    });
  }

  return { conversations: sortConversationsFifo(conversations), activeMessages };
}

export async function updateConversationUrgencyRecord(params: {
  organizationId: string;
  actorUserId: string;
  conversationId: string;
  urgency: ChatUrgency;
}): Promise<void> {
  const supabase = await createServerSupabaseClient();
  const { data: updated, error } = await supabase
    .from("conversations")
    .update({
      ai_urgency: params.urgency,
      ai_urgency_reason: "Ajustado manualmente desde Inbox",
    })
    .eq("id", params.conversationId)
    .eq("organization_id", params.organizationId)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(`No se pudo actualizar la urgencia: ${error.message}`);
  }
  if (!updated) {
    throw new Error("Conversación no encontrada en tu organización.");
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "conversation.urgency_updated",
      entityType: "conversation",
      entityId: params.conversationId,
      metadata: { ai_urgency: params.urgency },
    },
    supabase
  );
}

export async function markConversationReadRecord(params: {
  organizationId: string;
  conversationId: string;
}): Promise<void> {
  const supabase = await createServerSupabaseClient();
  await supabase
    .from("conversations")
    .update({ unread_count: 0 })
    .eq("id", params.conversationId)
    .eq("organization_id", params.organizationId)
    .gt("unread_count", 0);
}

export async function getChatMessageMediaSignedUrl(params: {
  organizationId: string;
  messageId: string;
}): Promise<string> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("messages")
    .select("id, media_storage_path")
    .eq("id", params.messageId)
    .eq("organization_id", params.organizationId)
    .maybeSingle();

  if (error || !data || !data.media_storage_path) {
    throw new Error("Adjunto no disponible para este mensaje.");
  }

  return getSignedAssetUrl(data.media_storage_path, {
    expiresInSeconds: 60 * 15,
    organizationId: params.organizationId,
  });
}

export async function toggleConversationAiModeRecord(params: {
  organizationId: string;
  actorUserId: string;
  conversationId: string;
  aiMode: ChatAiMode;
}): Promise<void> {
  const supabase = await createServerSupabaseClient();

  const { data: updated, error } = await supabase
    .from("conversations")
    .update({
      ai_mode: params.aiMode,
      takeover_by: params.aiMode === "human_takeover" ? params.actorUserId : null,
      takeover_at:
        params.aiMode === "human_takeover" ? new Date().toISOString() : null,
    })
    .eq("id", params.conversationId)
    .eq("organization_id", params.organizationId)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(`No se pudo cambiar el modo de IA: ${error.message}`);
  }
  if (!updated) {
    throw new Error("Conversación no encontrada en tu organización.");
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action:
        params.aiMode === "human_takeover"
          ? "conversation.human_takeover_enabled"
          : "conversation.ai_mode_resumed",
      entityType: "conversation",
      entityId: params.conversationId,
      metadata: { ai_mode: params.aiMode },
    },
    supabase
  );
}

export async function assignConversationAgentRecord(params: {
  organizationId: string;
  actorUserId: string;
  conversationId: string;
  assignedTo: string | null;
}): Promise<void> {
  const supabase = await createServerSupabaseClient();

  if (params.assignedTo) {
    await assertOrganizationReferences(supabase, params.organizationId, {
      assignedUserId: params.assignedTo,
    });
  }

  const { data: updated, error } = await supabase
    .from("conversations")
    .update({ assigned_to: params.assignedTo })
    .eq("id", params.conversationId)
    .eq("organization_id", params.organizationId)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(`No se pudo asignar la conversación: ${error.message}`);
  }
  if (!updated) {
    throw new Error("Conversación no encontrada en tu organización.");
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "conversation.assigned",
      entityType: "conversation",
      entityId: params.conversationId,
      metadata: { assigned_to: params.assignedTo },
    },
    supabase
  );
}

export async function scheduleVisitFromConversationRecord(params: {
  organizationId: string;
  actorUserId: string;
  conversationId: string;
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  propertyId?: string;
  reminder24hEnabled: boolean;
  timezone: string;
}): Promise<{ eventId: string; dealAdvanced: boolean }> {
  const supabase = await createServerSupabaseClient();

  const { data: conv, error: convErr } = await supabase
    .from("conversations")
    .select("id, contact_id, property_id, deal_id, assigned_to")
    .eq("id", params.conversationId)
    .eq("organization_id", params.organizationId)
    .single();

  if (convErr || !conv) {
    throw new Error("Conversación no encontrada.");
  }

  const effectivePropertyId = params.propertyId ?? conv.property_id ?? null;
  const effectiveAssignee = conv.assigned_to ?? params.actorUserId;

  if (params.propertyId) {
    await assertOrganizationReferences(supabase, params.organizationId, {
      propertyId: params.propertyId,
    });
  }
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

  const { data: event, error: eventErr } = await supabase
    .from("calendar_events")
    .insert({
      organization_id: params.organizationId,
      assigned_to: effectiveAssignee,
      property_id: effectivePropertyId,
      contact_id: conv.contact_id,
      deal_id: conv.deal_id,
      title: params.title,
      event_type: "showing",
      start_at: startAt,
      end_at: endAt,
      status: "scheduled",
      reminder_24h_enabled: params.reminder24hEnabled,
    })
    .select("id")
    .single();

  if (eventErr || !event) {
    throw new Error(
      `No se pudo agendar la visita: ${eventErr?.message ?? "error"}`
    );
  }

  let dealAdvanced = false;
  if (conv.deal_id) {
    const { data: deal } = await supabase
      .from("deals")
      .select("id, stage")
      .eq("id", conv.deal_id)
      .eq("organization_id", params.organizationId)
      .is("deleted_at", null)
      .maybeSingle();

    if (deal && deal.stage === "ai_qualified") {
      await supabase
        .from("deals")
        .update({
          stage: "visit_pending",
          stage_changed_at: new Date().toISOString(),
          next_step: `Visita agendada: ${params.date} ${params.startTime}`,
        })
        .eq("id", deal.id)
        .eq("organization_id", params.organizationId);
      dealAdvanced = true;
    }
  }

  if (params.date === getOrgTodayIsoDate(params.timezone)) {
    await supabase.from("daily_schedule_items").insert({
      organization_id: params.organizationId,
      assigned_to: effectiveAssignee,
      title: params.title,
      source: "broker",
      scheduled_date: params.date,
      scheduled_time: `${params.startTime}:00`,
      status: "pending",
      related_entity_type: "calendar_event",
      related_entity_id: event.id,
    });
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "calendar_event.scheduled_from_chat",
      entityType: "calendar_event",
      entityId: event.id,
      metadata: {
        conversation_id: conv.id,
        deal_advanced: dealAdvanced,
        reminder_24h_enabled: params.reminder24hEnabled,
      },
    },
    supabase
  );

  return { eventId: event.id, dealAdvanced };
}

export async function createChannelConnectionRecord(params: {
  organizationId: string;
  actorUserId: string;
  provider: "zernio" | "generic";
  channel: ChatChannel;
  externalAccountId: string;
  displayName: string;
}): Promise<void> {
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase
    .from("channel_connections")
    .insert({
      organization_id: params.organizationId,
      provider: params.provider,
      channel: params.channel,
      external_account_id: params.externalAccountId,
      display_name: params.displayName,
      status: "active",
    })
    .select("id")
    .single();

  if (error || !data) {
    if (error?.code === "23505") {
      throw new Error(
        "Ese identificador de cuenta externa ya está conectado a una organización."
      );
    }
    throw new Error(
      `No se pudo guardar la conexión de canal: ${error?.message ?? "error"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "channel_connection.created",
      entityType: "channel_connection",
      entityId: data.id,
      metadata: {
        provider: params.provider,
        channel: params.channel,
        external_account_id: params.externalAccountId,
      },
    },
    supabase
  );
}

export async function updateChannelConnectionStatusRecord(params: {
  organizationId: string;
  actorUserId: string;
  connectionId: string;
  status: "active" | "paused" | "disconnected";
}): Promise<void> {
  const supabase = await createServerSupabaseClient();

  const { data: updated, error } = await supabase
    .from("channel_connections")
    .update({ status: params.status })
    .eq("id", params.connectionId)
    .eq("organization_id", params.organizationId)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(
      `No se pudo actualizar el estado de la conexión: ${error.message}`
    );
  }
  if (!updated) {
    throw new Error("Conexión de canal no encontrada en tu organización.");
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "channel_connection.status_updated",
      entityType: "channel_connection",
      entityId: params.connectionId,
      metadata: { status: params.status },
    },
    supabase
  );
}
