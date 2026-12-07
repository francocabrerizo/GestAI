import { generateText } from "ai";
import {
  classifyChatUrgencyFromMessage,
  mergeEscalatedUrgency,
  normalizeChatUrgency,
} from "@/features/chat/domain";
import { recordAuditLog } from "@/shared/audit";
import { createAdminSupabaseClient } from "@/shared/db/supabase-admin";
import {
  evaluateBusinessHoursForAi,
  resolveOrganizationTimezone,
} from "@/shared/lib/dates";
import {
  isZernioConfigured,
  sendZernioOutboundMessage,
  type ZernioSupportedChannel,
} from "@/shared/messaging/zernio";
import { resolveLanguageModel } from "./provider";

const DEFAULT_MAX_AI_REPLIES_PER_HOUR = 5;

function getMaxAiRepliesPerHour(): number {
  const raw = Number(process.env.AI_AUTO_REPLY_MAX_PER_HOUR ?? "");
  if (Number.isInteger(raw) && raw >= 1 && raw <= 60) {
    return raw;
  }
  return DEFAULT_MAX_AI_REPLIES_PER_HOUR;
}

/**
 * Respuesta automática acotada de Gest AI en conversaciones entrantes de Zernio
 * mientras `conversations.ai_mode === 'ai_active'`.
 *
 * Controles de seguridad y gobernanza (Hardening Post-Fase 8):
 * - 100% de las lecturas y escrituras con `service_role` filtran explícitamente por `organization_id`.
 * - Respeta `organizations.ai_auto_reply_enabled`, `organizations.timezone` y `organizations.business_hours`.
 * - Rate-limit defensivo por conversación (máximo N respuestas automáticas/hora consultando `messages`).
 * - JAMÁS muta agenda, deals ni contratos sin confirmación humana en `ai_action_proposals`.
 * - Si `LLM_API_KEY` o `ZERNIO_API_KEY` faltan, no realiza envíos falsos.
 */
export async function maybeAutoReplyInboundConversation(params: {
  organizationId: string;
  conversationId: string;
  channel: ZernioSupportedChannel;
  externalAccountId: string;
  recipientExternalId: string;
  inboundBody: string;
}): Promise<{ replied: boolean; reason?: string }> {
  const llm = resolveLanguageModel();
  if (!llm) {
    return { replied: false, reason: "LLM_API_KEY no configurada" };
  }

  const admin = createAdminSupabaseClient();

  const { data: conv } = await admin
    .from("conversations")
    .select("id, ai_mode, ai_urgency, property_id, contact_id")
    .eq("id", params.conversationId)
    .eq("organization_id", params.organizationId)
    .maybeSingle();

  if (!conv) {
    return { replied: false, reason: "Conversación no encontrada" };
  }

  // Categorizar urgencia IA sobre el mensaje entrante incluso si está en Human Takeover
  const inferred = classifyChatUrgencyFromMessage(params.inboundBody);
  const nextUrgency = mergeEscalatedUrgency(
    normalizeChatUrgency(conv.ai_urgency),
    inferred.urgency
  );
  if (nextUrgency !== conv.ai_urgency || inferred.reason) {
    await admin
      .from("conversations")
      .update({
        ai_urgency: nextUrgency,
        ...(inferred.reason && nextUrgency === inferred.urgency
          ? { ai_urgency_reason: inferred.reason }
          : {}),
      })
      .eq("id", conv.id)
      .eq("organization_id", params.organizationId);
  }

  if (conv.ai_mode !== "ai_active") {
    return { replied: false, reason: "Conversación en modo Human Takeover" };
  }

  const [{ data: org }, { data: property }] = await Promise.all([
    admin
      .from("organizations")
      .select(
        "name, default_region, default_currency, timezone, business_hours, ai_auto_reply_enabled"
      )
      .eq("id", params.organizationId)
      .maybeSingle(),
    conv.property_id
      ? admin
          .from("properties")
          .select(
            "title, operation_type, price, currency, neighborhood, city, description"
          )
          .eq("id", conv.property_id)
          .eq("organization_id", params.organizationId)
          .is("deleted_at", null)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  if (!org) {
    return { replied: false, reason: "Organización no encontrada" };
  }

  if (org.ai_auto_reply_enabled === false) {
    return {
      replied: false,
      reason: "Auto-respuesta IA desactivada para la organización",
    };
  }

  const orgTimezone = resolveOrganizationTimezone(
    org.timezone,
    org.default_region === "US" ? "US" : "AR"
  );
  const hoursEval = evaluateBusinessHoursForAi(org.business_hours, orgTimezone);

  if (!hoursEval.allowAiAutoReply) {
    return { replied: false, reason: hoursEval.reason };
  }

  // Rate-limit defensivo por conversación (anti-loop / anti-spam de costos LLM)
  const maxRepliesPerHour = getMaxAiRepliesPerHour();
  const oneHourAgoIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count: recentAiRepliesCount } = await admin
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", params.organizationId)
    .eq("conversation_id", conv.id)
    .eq("sender_type", "ai_agent")
    .gte("created_at", oneHourAgoIso);

  if ((recentAiRepliesCount ?? 0) >= maxRepliesPerHour) {
    await recordAuditLog(
      {
        organizationId: params.organizationId,
        actorType: "system",
        actorId: null,
        action: "ai_agent.auto_reply_rate_limited",
        entityType: "conversation",
        entityId: conv.id,
        metadata: {
          recent_count: recentAiRepliesCount ?? 0,
          max_per_hour: maxRepliesPerHour,
        },
      },
      admin
    );
    return {
      replied: false,
      reason: `Límite defensivo alcanzado (${maxRepliesPerHour} respuestas IA/hora en esta conversación).`,
    };
  }

  const propertyContext = property
    ? `Propiedad consultada: ${property.title} (${property.operation_type === "rent" ? "Alquiler" : "Venta"}), precio: ${property.price ? `${property.currency} ${property.price}` : "a consultar"}, ubicación: ${property.neighborhood ?? ""} ${property.city ?? ""}.`
    : "Consulta general (sin propiedad específica asociada aún).";

  const scheduleHint = hoursEval.isWithinBusinessHours
    ? `Hora local de la inmobiliaria (${orgTimezone}): ${hoursEval.localHhmm} (dentro de horario comercial).`
    : `Hora local de la inmobiliaria (${orgTimezone}): ${hoursEval.localHhmm} (fuera de horario comercial; aclara amablemente que un asesor retomará en horario laboral si requiere gestión presencial).`;

  try {
    const { text } = await generateText({
      model: llm.model,
      system: [
        `Eres el asistente de atención inicial de la inmobiliaria "${org.name}".`,
        `Responde de manera cercana, clara, breve (máximo 3 oraciones) y profesional en español.`,
        `Nunca confirmes un horario de visita definitivo por tu cuenta: pregunta qué día/franja horaria prefiere para que un asesor confirme la agenda.`,
        scheduleHint,
        propertyContext,
      ].join("\n"),
      prompt: `Mensaje recibido del cliente: "${params.inboundBody}"`,
    });

    const replyText = text.trim();
    if (!replyText) return { replied: false, reason: "Respuesta vacía" };

    // Guardar sugerencia IA con filtro explícito de organization_id
    await admin
      .from("conversations")
      .update({ ai_suggested_reply: replyText })
      .eq("id", conv.id)
      .eq("organization_id", params.organizationId);

    if (!isZernioConfigured()) {
      return {
        replied: false,
        reason: "Sugerencia IA guardada; ZERNIO_API_KEY pendiente para envío.",
      };
    }

    const sent = await sendZernioOutboundMessage({
      organizationId: params.organizationId,
      channel: params.channel,
      externalAccountId: params.externalAccountId,
      recipientExternalId: params.recipientExternalId,
      body: replyText,
      metadata: {
        conversation_id: conv.id,
        sender_type: "ai_agent",
      },
    });

    if (!sent.ok) {
      return { replied: false, reason: sent.error };
    }

    const nowIso = new Date().toISOString();
    await admin.from("messages").insert({
      organization_id: params.organizationId,
      conversation_id: conv.id,
      direction: "outbound",
      sender_type: "ai_agent",
      sender_display_name: "Gest AI",
      content_type: "text",
      body: replyText,
      external_message_id: sent.externalMessageId ?? null,
      delivery_status: "sent",
      metadata: {
        provider: "zernio",
        model: llm.modelId,
        timezone: orgTimezone,
      },
    });

    await admin
      .from("conversations")
      .update({
        last_message_preview: replyText.slice(0, 180),
        last_message_at: nowIso,
      })
      .eq("id", conv.id)
      .eq("organization_id", params.organizationId);

    await recordAuditLog(
      {
        organizationId: params.organizationId,
        actorType: "ai_agent",
        actorId: null,
        action: "ai_agent.auto_replied",
        entityType: "conversation",
        entityId: conv.id,
        metadata: {
          channel: params.channel,
          model: llm.modelId,
          within_business_hours: hoursEval.isWithinBusinessHours,
        },
      },
      admin
    );

    return { replied: true };
  } catch (error) {
    return {
      replied: false,
      reason:
        error instanceof Error ? error.message : "Error de auto-respuesta IA",
    };
  }
}
