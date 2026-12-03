import {
  isZernioConfigured,
  sendZernioOutboundMessage,
} from "./zernio";

export interface ReminderDispatchPayload {
  organizationId: string;
  externalAccountId?: string | null;
  recipientPhone: string;
  recipientName: string;
  messageBody: string;
  mediaUrl?: string;
}

export interface ReminderDispatchResult {
  sent: boolean;
  configured: boolean;
  externalMessageId?: string;
  reason?: string;
}

export function isMessagingProviderConfigured(): boolean {
  return isZernioConfigured();
}

export async function dispatchOutboundWhatsAppReminder(
  payload: ReminderDispatchPayload
): Promise<ReminderDispatchResult> {
  const result = await sendZernioOutboundMessage({
    organizationId: payload.organizationId,
    channel: "whatsapp",
    externalAccountId: payload.externalAccountId,
    recipientExternalId: payload.recipientPhone,
    body: payload.messageBody,
    mediaUrl: payload.mediaUrl,
    metadata: {
      recipient_name: payload.recipientName,
    },
  });

  return {
    sent: result.ok,
    configured: result.configured,
    externalMessageId: result.externalMessageId,
    reason: result.error,
  };
}
