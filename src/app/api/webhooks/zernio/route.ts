import { NextResponse, type NextRequest } from "next/server";
import {
  ingestInboundWebhookMessage,
  type MessagingChannel,
} from "@/shared/messaging/ingestion";
import { verifyZernioWebhookSignature } from "@/shared/messaging/zernio";

function normalizeZernioChannel(raw: unknown): MessagingChannel {
  const val = String(raw ?? "").toLowerCase();
  if (val === "instagram" || val === "ig") return "instagram";
  if (val === "messenger" || val === "fb" || val === "facebook") {
    return "messenger";
  }
  return "whatsapp";
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signatureHeader =
    request.headers.get("x-zernio-signature") ??
    request.headers.get("x-hub-signature-256") ??
    request.headers.get("x-signature");

  const sigCheck = verifyZernioWebhookSignature(rawBody, signatureHeader);
  if (!sigCheck.secretConfigured) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "ZERNIO_WEBHOOK_SECRET no configurado en el servidor. Configura la variable de entorno antes de recibir webhooks de Zernio.",
      },
      { status: 503 }
    );
  }

  if (!sigCheck.valid) {
    return NextResponse.json(
      { ok: false, error: "Firma HMAC de Zernio inválida." },
      { status: 401 }
    );
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Cuerpo JSON inválido." },
      { status: 400 }
    );
  }

  const externalEventId = String(
    payload.event_id ?? payload.id ?? payload.message_id ?? ""
  ).trim();
  const externalAccountId = String(
    payload.account_id ?? payload.external_account_id ?? payload.channel_id ?? ""
  ).trim();
  const senderExternalId = String(
    payload.from ?? payload.sender_id ?? payload.contact_id ?? ""
  ).trim();
  const body = String(
    payload.text ?? payload.body ?? payload.message ?? ""
  ).trim();

  if (!externalEventId || !externalAccountId || !senderExternalId || !body) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Payload incompleto: se requieren event_id, account_id, from y text/body.",
      },
      { status: 400 }
    );
  }

  const channel = normalizeZernioChannel(payload.channel);
  const externalThreadId = String(
    payload.thread_id ?? payload.conversation_id ?? `${channel}:${senderExternalId}`
  ).trim();

  try {
    const result = await ingestInboundWebhookMessage({
      provider: "zernio",
      channel,
      externalEventId,
      eventType: String(payload.event_type ?? "message.inbound"),
      externalAccountId,
      externalThreadId,
      externalMessageId: payload.message_id
        ? String(payload.message_id)
        : externalEventId,
      senderExternalId,
      senderName: String(payload.sender_name ?? payload.contact_name ?? senderExternalId),
      senderPhone: payload.phone ? String(payload.phone) : null,
      senderEmail: payload.email ? String(payload.email) : null,
      body,
      propertyCodeOrId: payload.property_code
        ? String(payload.property_code)
        : payload.property_id
          ? String(payload.property_id)
          : null,
      signatureValid: true,
      rawPayload: payload,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Error procesando webhook de Zernio.",
      },
      { status: 500 }
    );
  }
}
