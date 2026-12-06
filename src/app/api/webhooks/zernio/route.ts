import { NextResponse, type NextRequest } from "next/server";
import {
  ingestInboundWebhookMessage,
  ingestWebhookDeliveryReceipt,
  parseZernioWebhookPayload,
} from "@/shared/messaging/ingestion";
import { verifyZernioWebhookSignature } from "@/shared/messaging/zernio";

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
    const parsed = JSON.parse(rawBody);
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

  const normalized = parseZernioWebhookPayload(payload);

  try {
    if (normalized.kind === "ignored") {
      // Responder 200 idempotente ante eventos de ciclo de vida / sin contenido accionable
      // para evitar reintentos infinitos de Zernio.
      return NextResponse.json(
        { ok: true, ignored: true, reason: normalized.reason },
        { status: 200 }
      );
    }

    if (normalized.kind === "status") {
      const result = await ingestWebhookDeliveryReceipt(normalized.receipt);
      return NextResponse.json(result, { status: 200 });
    }

    const result = await ingestInboundWebhookMessage(normalized.event);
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
