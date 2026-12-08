import crypto from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { verifyZernioWebhookSignature } from "./zernio";

describe("verifyZernioWebhookSignature — verificación HMAC-SHA256", () => {
  const originalSecret = process.env.ZERNIO_WEBHOOK_SECRET;

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.ZERNIO_WEBHOOK_SECRET;
    } else {
      process.env.ZERNIO_WEBHOOK_SECRET = originalSecret;
    }
  });

  it("acepta firmas hex en minúsculas y mayúsculas (con o sin prefijo sha256=)", () => {
    process.env.ZERNIO_WEBHOOK_SECRET = "test-webhook-secret-123";
    const body = JSON.stringify({ event_id: "evt_1", text: "Hola" });
    const sigHex = crypto
      .createHmac("sha256", "test-webhook-secret-123")
      .update(body, "utf8")
      .digest("hex");

    expect(verifyZernioWebhookSignature(body, `sha256=${sigHex}`)).toEqual({
      valid: true,
      secretConfigured: true,
    });
    expect(
      verifyZernioWebhookSignature(body, `SHA256=${sigHex.toUpperCase()}`)
    ).toEqual({
      valid: true,
      secretConfigured: true,
    });
    expect(verifyZernioWebhookSignature(body, sigHex.toUpperCase())).toEqual({
      valid: true,
      secretConfigured: true,
    });
  });

  it("rechaza firmas inválidas, cuerpo alterado o cabecera ausente", () => {
    process.env.ZERNIO_WEBHOOK_SECRET = "test-webhook-secret-123";
    const body = JSON.stringify({ event_id: "evt_1", text: "Hola" });
    const sigHex = crypto
      .createHmac("sha256", "test-webhook-secret-123")
      .update(body, "utf8")
      .digest("hex");

    expect(
      verifyZernioWebhookSignature(`${body} `, `sha256=${sigHex}`).valid
    ).toBe(false);
    expect(verifyZernioWebhookSignature(body, null).valid).toBe(false);
    expect(verifyZernioWebhookSignature(body, "sha256=deadbeef").valid).toBe(
      false
    );
  });
});
