"use server";

import { revalidatePath } from "next/cache";
import {
  assertPermission,
  hasAnyPermission,
  hasPermission,
  PERMISSIONS,
} from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import type {
  ChatAiMode,
  ChatConversationItem,
  ChatMessageItem,
  ChatUrgency,
} from "./domain";
import {
  assignConversationAgentRecord,
  createChannelConnectionRecord,
  createConversationRecord,
  getChatLiveInboxSnapshot,
  getChatMessageMediaSignedUrl,
  markConversationReadRecord,
  scheduleVisitFromConversationRecord,
  sendConversationMessageRecord,
  toggleConversationAiModeRecord,
  updateChannelConnectionStatusRecord,
  updateConversationUrgencyRecord,
} from "./repository";
import {
  assignConversationSchema,
  createChannelConnectionSchema,
  createConversationSchema,
  scheduleVisitFromChatSchema,
  sendChatMessageSchema,
  toggleAiModeSchema,
  updateChannelConnectionStatusSchema,
  updateConversationUrgencySchema,
  type CreateChannelConnectionInput,
  type CreateConversationInput,
  type ScheduleVisitFromChatInput,
} from "./schema";

export interface ChatActionResult<T = void> {
  ok: boolean;
  data?: T;
  notice?: string;
  error?: string;
}

export async function createConversationAction(
  input: CreateConversationInput
): Promise<ChatActionResult<{ conversationId: string }>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.CHAT_WRITE);

  const parsed = createConversationSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        "Revisa los datos para iniciar conversación.",
    };
  }

  try {
    const result = await createConversationRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorName: ctx.user.fullName,
      contactId: parsed.data.contactId,
      channel: parsed.data.channel,
      propertyId: parsed.data.propertyId,
      dealId: parsed.data.dealId,
      initialMessage: parsed.data.initialMessage,
    });

    revalidatePath("/chat");
    revalidatePath("/contacts");
    return {
      ok: true,
      data: { conversationId: result.conversationId },
      notice: result.deliveryNotice,
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo crear la conversación.",
    };
  }
}

export async function sendChatMessageAction(input: {
  conversationId: string;
  body: string;
}): Promise<ChatActionResult<ChatMessageItem>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.CHAT_WRITE);

  const parsed = sendChatMessageSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Mensaje inválido.",
    };
  }

  try {
    const { message, deliveryNotice } = await sendConversationMessageRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorName: ctx.user.fullName,
      conversationId: parsed.data.conversationId,
      body: parsed.data.body,
    });

    revalidatePath("/chat");
    revalidatePath("/contacts");
    return { ok: true, data: message, notice: deliveryNotice };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "No se pudo enviar el mensaje.",
    };
  }
}

export async function toggleConversationAiModeAction(input: {
  conversationId: string;
  aiMode: ChatAiMode;
}): Promise<ChatActionResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.CHAT_WRITE);

  const parsed = toggleAiModeSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Parámetros inválidos." };
  }

  try {
    await toggleConversationAiModeRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      conversationId: parsed.data.conversationId,
      aiMode: parsed.data.aiMode,
    });

    revalidatePath("/chat");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "No se pudo actualizar modo IA.",
    };
  }
}

export async function updateConversationUrgencyAction(input: {
  conversationId: string;
  urgency: ChatUrgency;
}): Promise<ChatActionResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.CHAT_WRITE);

  const parsed = updateConversationUrgencySchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Nivel de urgencia inválido." };
  }

  try {
    await updateConversationUrgencyRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      conversationId: parsed.data.conversationId,
      urgency: parsed.data.urgency,
    });
    revalidatePath("/chat");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo actualizar la urgencia.",
    };
  }
}

export async function assignConversationAgentAction(input: {
  conversationId: string;
  assignedTo: string | null;
}): Promise<ChatActionResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.CHAT_WRITE);

  const parsed = assignConversationSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Parámetros de asignación inválidos." };
  }

  try {
    await assignConversationAgentRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      conversationId: parsed.data.conversationId,
      assignedTo: parsed.data.assignedTo,
    });

    revalidatePath("/chat");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo asignar la conversación.",
    };
  }
}

export async function scheduleVisitFromChatAction(
  input: ScheduleVisitFromChatInput
): Promise<ChatActionResult<{ eventId: string; dealAdvanced: boolean }>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.CHAT_WRITE);
  assertPermission(ctx, PERMISSIONS.CALENDAR_WRITE);

  const parsed = scheduleVisitFromChatSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Revisa los datos de la visita.",
    };
  }

  try {
    const result = await scheduleVisitFromConversationRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      conversationId: parsed.data.conversationId,
      title: parsed.data.title,
      date: parsed.data.date,
      startTime: parsed.data.startTime,
      endTime: parsed.data.endTime,
      propertyId: parsed.data.propertyId,
      reminder24hEnabled: parsed.data.reminder24hEnabled,
      timezone: ctx.organization.timezone,
    });

    revalidatePath("/chat");
    revalidatePath("/calendar");
    revalidatePath("/pipeline");
    revalidatePath("/");
    return { ok: true, data: result };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo agendar la visita.",
    };
  }
}

export async function createChannelConnectionAction(
  input: CreateChannelConnectionInput
): Promise<ChatActionResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.TEAM_MANAGE);

  const parsed = createChannelConnectionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        "Revisa los datos de conexión del canal.",
    };
  }

  try {
    await createChannelConnectionRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      provider: parsed.data.provider,
      channel: parsed.data.channel,
      externalAccountId: parsed.data.externalAccountId,
      displayName: parsed.data.displayName,
    });

    revalidatePath("/chat");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo conectar el canal.",
    };
  }
}

export async function updateChannelConnectionStatusAction(input: {
  connectionId: string;
  status: "active" | "paused" | "disconnected";
}): Promise<ChatActionResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.TEAM_MANAGE);

  const parsed = updateChannelConnectionStatusSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Datos de estado inválidos." };
  }

  try {
    await updateChannelConnectionStatusRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      connectionId: parsed.data.connectionId,
      status: parsed.data.status,
    });

    revalidatePath("/chat");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo cambiar el estado del canal.",
    };
  }
}

export async function refreshChatInboxAction(input?: {
  activeConversationId?: string | null;
}): Promise<
  ChatActionResult<{
    conversations: ChatConversationItem[];
    activeMessages: ChatMessageItem[] | null;
  }>
> {
  const ctx = await getAuthContext();
  if (!hasAnyPermission(ctx, [PERMISSIONS.CHAT_READ, PERMISSIONS.CHAT_WRITE])) {
    return { ok: false, error: "Sin permisos para consultar el Inbox." };
  }

  const activeId =
    input?.activeConversationId &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      input.activeConversationId
    )
      ? input.activeConversationId
      : null;

  try {
    const snapshot = await getChatLiveInboxSnapshot({
      organizationId: ctx.organization.id,
      activeConversationId: activeId,
    });
    return { ok: true, data: snapshot };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo actualizar el Inbox.",
    };
  }
}

export async function markConversationReadAction(
  conversationId: string
): Promise<ChatActionResult> {
  const ctx = await getAuthContext();
  if (!hasPermission(ctx, PERMISSIONS.CHAT_WRITE)) {
    return { ok: false, error: "Sin permisos de escritura en el Inbox." };
  }
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      conversationId
    )
  ) {
    return { ok: false, error: "Conversación inválida." };
  }

  try {
    await markConversationReadRecord({
      organizationId: ctx.organization.id,
      conversationId,
    });
    return { ok: true };
  } catch {
    return { ok: false, error: "No se pudo marcar como leída." };
  }
}

export async function getChatMessageMediaUrlAction(
  messageId: string
): Promise<ChatActionResult<{ url: string }>> {
  const ctx = await getAuthContext();
  if (!hasAnyPermission(ctx, [PERMISSIONS.CHAT_READ, PERMISSIONS.CHAT_WRITE])) {
    return { ok: false, error: "Sin permisos para ver adjuntos." };
  }
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      messageId
    )
  ) {
    return { ok: false, error: "Mensaje inválido." };
  }

  try {
    const url = await getChatMessageMediaSignedUrl({
      organizationId: ctx.organization.id,
      messageId,
    });
    return { ok: true, data: { url } };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "No se pudo abrir el adjunto.",
    };
  }
}
