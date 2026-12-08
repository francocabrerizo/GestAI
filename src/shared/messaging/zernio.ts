import crypto from "node:crypto";

export type ZernioSupportedChannel = "whatsapp" | "instagram" | "messenger";

export interface ZernioOutboundPayload {
  organizationId: string;
  channel: ZernioSupportedChannel;
  externalAccountId?: string | null;
  recipientExternalId: string;
  body: string;
  mediaUrl?: string;
  metadata?: Record<string, string | null | undefined>;
}

export interface ZernioOutboundResult {
  ok: boolean;
  configured: boolean;
  externalMessageId?: string;
  error?: string;
}

export function isZernioConfigured(): boolean {
  return Boolean(process.env.ZERNIO_API_KEY?.trim());
}

export function isZernioWebhookSecretConfigured(): boolean {
  return Boolean(process.env.ZERNIO_WEBHOOK_SECRET?.trim());
}

export function verifyZernioWebhookSignature(
  rawBody: string,
  signatureHeader: string | null
): { valid: boolean; secretConfigured: boolean } {
  const secret = process.env.ZERNIO_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return { valid: false, secretConfigured: false };
  }
  if (!signatureHeader) {
    return { valid: false, secretConfigured: true };
  }

  const cleanSig = signatureHeader.trim().replace(/^sha256=/i, "").toLowerCase();
  const expectedHex = crypto
    .createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("hex");

  const sigBuf = Buffer.from(cleanSig, "utf8");
  const expectedBuf = Buffer.from(expectedHex, "utf8");

  if (sigBuf.length !== expectedBuf.length) {
    return { valid: false, secretConfigured: true };
  }

  return {
    valid: crypto.timingSafeEqual(sigBuf, expectedBuf),
    secretConfigured: true,
  };
}

export async function sendZernioOutboundMessage(
  payload: ZernioOutboundPayload
): Promise<ZernioOutboundResult> {
  const apiKey = process.env.ZERNIO_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      configured: false,
      error:
        "Integración de mensajería externa no configurada. El mensaje se guardó en el CRM con estado pendiente de envío.",
    };
  }

  const baseUrl =
    process.env.ZERNIO_API_BASE_URL?.trim() || "https://api.zernio.com/v1";

  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, "")}/messages/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        channel: payload.channel,
        account_id: payload.externalAccountId ?? undefined,
        to: payload.recipientExternalId,
        text: payload.body,
        media_url: payload.mediaUrl,
        metadata: {
          organization_id: payload.organizationId,
          ...payload.metadata,
        },
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      return {
        ok: false,
        configured: true,
        error: `Zernio respondió HTTP ${response.status}: ${errBody.slice(0, 220)}`,
      };
    }

    const parsed = (await response.json().catch(() => ({}))) as {
      id?: string;
      message_id?: string;
    };

    return {
      ok: true,
      configured: true,
      externalMessageId: parsed.id ?? parsed.message_id,
    };
  } catch (error) {
    return {
      ok: false,
      configured: true,
      error:
        error instanceof Error
          ? error.message
          : "Error de red al invocar Zernio API.",
    };
  }
}
