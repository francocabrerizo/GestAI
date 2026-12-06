import { describe, expect, it } from "vitest";
import {
  buildMessageDisplayPreview,
  parseZernioWebhookPayload,
} from "./ingestion";

describe("parseZernioWebhookPayload — multimedia y recibos de entrega/lectura", () => {
  it("acepta mensajes de WhatsApp con imagen sin texto (ej. comprobante de transferencia)", () => {
    const parsed = parseZernioWebhookPayload({
      event_id: "evt_img_01",
      event_type: "message.inbound",
      channel: "whatsapp",
      account_id: "wa_acc_1",
      from: "5491155551234",
      sender_name: "Inquilino Pérez",
      content_type: "image",
      media_url: "https://cdn.zernio.test/media/comprobante.jpg",
      mime_type: "image/jpeg",
    });

    expect(parsed.kind).toBe("message");
    if (parsed.kind === "message") {
      expect(parsed.event.contentType).toBe("image");
      expect(parsed.event.body).toBe("");
      expect(parsed.event.mediaUrl).toBe(
        "https://cdn.zernio.test/media/comprobante.jpg"
      );
      expect(
        buildMessageDisplayPreview(
          parsed.event.body,
          parsed.event.contentType ?? "text",
          parsed.event.mediaFileName
        )
      ).toBe("[Imagen adjunta]");
    }
  });

  it("acepta documentos PDF con caption y notas de voz/audio", () => {
    const docParsed = parseZernioWebhookPayload({
      id: "evt_pdf_02",
      channel: "whatsapp",
      account_id: "wa_acc_1",
      from: "5491155559999",
      caption: "Adjunto recibo de sueldo",
      attachments: [
        {
          url: "https://cdn.zernio.test/docs/recibo.pdf",
          mime_type: "application/pdf",
          filename: "recibo.pdf",
        },
      ],
    });

    expect(docParsed.kind).toBe("message");
    if (docParsed.kind === "message") {
      expect(docParsed.event.contentType).toBe("document");
      expect(docParsed.event.body).toBe("Adjunto recibo de sueldo");
      expect(docParsed.event.mediaFileName).toBe("recibo.pdf");
    }

    const audioParsed = parseZernioWebhookPayload({
      event_id: "evt_aud_03",
      channel: "whatsapp",
      account_id: "wa_acc_1",
      from: "5491155558888",
      media: {
        type: "voice",
        url: "https://cdn.zernio.test/audio/nota.ogg",
        mime_type: "audio/ogg",
      },
    });

    expect(audioParsed.kind).toBe("message");
    if (audioParsed.kind === "message") {
      expect(audioParsed.event.contentType).toBe("audio");
      expect(audioParsed.event.mediaUrl).toBe(
        "https://cdn.zernio.test/audio/nota.ogg"
      );
    }
  });

  it("procesa recibos de entrega y lectura (delivered / read) sin devolver error", () => {
    const delivered = parseZernioWebhookPayload({
      event_id: "evt_status_1",
      event_type: "message.delivered",
      account_id: "wa_acc_1",
      message_id: "wamid.123",
      status: "delivered",
    });

    expect(delivered.kind).toBe("status");
    if (delivered.kind === "status") {
      expect(delivered.receipt.deliveryStatus).toBe("delivered");
      expect(delivered.receipt.externalMessageId).toBe("wamid.123");
    }

    const read = parseZernioWebhookPayload({
      event_id: "evt_status_2",
      event_type: "message.read",
      account_id: "wa_acc_1",
      message_id: "wamid.123",
    });

    expect(read.kind).toBe("status");
    if (read.kind === "status") {
      expect(read.receipt.deliveryStatus).toBe("read");
    }
  });

  it("ignora limpiamente eventos de ciclo de vida sin contenido (ej. typing)", () => {
    const typing = parseZernioWebhookPayload({
      event_id: "evt_typing_1",
      event_type: "typing.start",
      account_id: "wa_acc_1",
      from: "5491155551234",
    });
    expect(typing.kind).toBe("ignored");
  });
});
