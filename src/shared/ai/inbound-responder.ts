import { generateText } from "ai";
import { recordAuditLog } from "@/shared/audit";
import { createAdminSupabaseClient } from "@/shared/db/supabase-admin";
import {
  isZernioConfigured,
  sendZernioOutboundMessage,
  type ZernioSupportedChannel,
} from "@/shared/messaging/zernio";
import { resolveLanguageModel } from "./provider";

/**
 * Respuesta automática acotada de Gest AI en conversaciones entrantes de Zernio
 * mientras `conversations.ai_mode === 'ai_active'`.
 *
 * Regla del PO:
 * - Solo lee contexto de la organización/propiedad y responde texto amable al lead.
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
    .select("id, ai_mode, property_id, contact_id")
    .eq("id", params.conversationId)
    .eq("organization_id", params.organizationId)
    .maybeSingle();

  if (!conv || conv.ai_mode !== "ai_active") {
    return { replied: false, reason: "Conversación en modo Human Takeover" };
  }

  const [{ data: org }, { data: property }] = await Promise.all([
    admin
      .from("organizations")
      .select("name, default_currency")
      .eq("id", params.organizationId)
      .maybeSingle(),
    conv.property_id
      ? admin
          .from("properties")
          .select("title, operation_type, price, currency, neighborhood, city, description")
          .eq("id", conv.property_id)
          .eq("organization_id", params.organizationId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const propertyContext = property
    ? `Propiedad consultada: ${property.title} (${property.operation_type === "rent" ? "Alquiler" : "Venta"}), precio: ${property.price ? `${property.currency} ${property.price}` : "a consultar"}, ubicación: ${property.neighborhood ?? ""} ${property.city ?? ""}.`
    : "Consulta general (sin propiedad específica asociada aún).";

  try {
    const { text } = await generateText({
      model: llm.model,
      system: [
        `Eres el asistente de atención inicial de la inmobiliaria "${org?.name ?? "GestAI"}".`,
        `Responde de manera cercana, clara, breve (máximo 3 oraciones) y profesional en español.`,
        `Nunca confirmes un horario de visita definitivo por tu cuenta: pregunta qué día/franja horaria prefiere para que un asesor confirme la agenda.`,
        propertyContext,
      ].join("\n"),
      prompt: `Mensaje recibido del cliente: "${params.inboundBody}"`,
    });

    const replyText = text.trim();
    if (!replyText) return { replied: false, reason: "Respuesta vacía" };

    // Guardar siempre sugerencia IA en la conversación
    await admin
      .from("conversations")
      .update({ ai_suggested_reply: replyText })
      .eq("id", conv.id);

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
      metadata: { provider: "zernio", model: llm.modelId },
    });

    await admin
      .from("conversations")
      .update({
        last_message_preview: replyText.slice(0, 180),
        last_message_at: nowIso,
      })
      .eq("id", conv.id);

    await recordAuditLog(
      {
        organizationId: params.organizationId,
        actorType: "ai_agent",
        actorId: null,
        action: "ai_agent.auto_replied",
        entityType: "conversation",
        entityId: conv.id,
        metadata: { channel: params.channel, model: llm.modelId },
      },
      admin
    );

    return { replied: true };
  } catch (error) {
    return {
      replied: false,
      reason: error instanceof Error ? error.message : "Error de auto-respuesta IA",
    };
  }
}
