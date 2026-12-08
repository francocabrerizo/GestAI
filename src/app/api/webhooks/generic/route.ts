import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import {
  ingestInboundWebhookMessage,
  type MessagingChannel,
} from "@/shared/messaging/ingestion";

function verifyGenericWebhookSecret(request: NextRequest): {
  valid: boolean;
  configured: boolean;
} {
  const expected =
    process.env.GENERIC_WEBHOOK_SECRET?.trim() ||
    process.env.ZERNIO_WEBHOOK_SECRET?.trim();
  if (!expected) {
    return { valid: false, configured: false };
  }

  const headerSecret = request.headers.get("x-webhook-secret")?.trim() ?? "";
  const authHeader = request.headers.get("authorization") ?? "";
  const bearer = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const provided = headerSecret || bearer;
  if (!provided) {
    return { valid: false, configured: true };
  }

  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) {
    return { valid: false, configured: true };
  }

  return { valid: crypto.timingSafeEqual(a, b), configured: true };
}

function normalizeGenericChannel(raw: unknown): MessagingChannel {
  const val = String(raw ?? "").toLowerCase();
  if (val === "telegram") return "telegram";
  if (val === "sms") return "sms";
  return "portal";
}

export async function POST(request: NextRequest) {
  const secretCheck = verifyGenericWebhookSecret(request);
  if (!secretCheck.configured) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "GENERIC_WEBHOOK_SECRET no está configurado en el servidor para recibir consultas de portales/Telegram/SMS.",
      },
      { status: 503 }
    );
  }

  if (!secretCheck.valid) {
    return NextResponse.json(
      { ok: false, error: "Secreto de webhook genérico inválido." },
      { status: 401 }
    );
  }

  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        { ok: false, error: "Cuerpo JSON inválido." },
        { status: 400 }
      );
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Cuerpo JSON inválido." },
      { status: 400 }
    );
  }

  const externalEventId = String(
    payload.event_id ?? payload.id ?? ""
  ).trim();
  const externalAccountId = String(
    payload.account_id ?? payload.external_account_id ?? ""
  ).trim();
  const senderExternalId = String(
    payload.from ?? payload.sender_id ?? payload.email ?? payload.phone ?? ""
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

  const channel = normalizeGenericChannel(payload.channel);
  const externalThreadId = String(
    payload.thread_id ?? `${channel}:${senderExternalId}`
  ).trim();

  try {
    const result = await ingestInboundWebhookMessage({
      provider: "generic",
      channel,
      externalEventId,
      eventType: String(payload.event_type ?? "lead.inquiry"),
      externalAccountId,
      externalThreadId,
      externalMessageId: payload.message_id
        ? String(payload.message_id)
        : externalEventId,
      senderExternalId,
      senderName: String(payload.sender_name ?? senderExternalId),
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
    console.error("[webhook/generic] unexpected error:", error);
    return NextResponse.json(
      {
        ok: false,
        error: "Error interno procesando webhook genérico.",
      },
      { status: 500 }
    );
  }
}
