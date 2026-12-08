import { describe, expect, it } from "vitest";
import { MAX_MONEY_AMOUNT, parseLocalizedMoneyInput } from "./money";
import {
  sanitizeExternalHttpUrl,
  sanitizeInstagramHref,
  sanitizeMailtoHref,
  sanitizeTelHref,
} from "./safe-links";

describe("safe-links — sanitización de hrefs dinámicos contra XSS e inyección", () => {
  it("sanitiza teléfonos para tel: y rechaza payloads sin dígitos suficientes", () => {
    expect(sanitizeTelHref("+54 9 11 5555-1234")).toBe("tel:+549115555-1234");
    expect(sanitizeTelHref("javascript:alert(1)")).toBeNull();
    expect(sanitizeTelHref("abc")).toBeNull();
  });

  it("sanitiza correos para mailto: y rechaza inyecciones o espacios", () => {
    expect(sanitizeMailtoHref("broker@gestai.app")).toBe(
      "mailto:broker@gestai.app"
    );
    expect(sanitizeMailtoHref("user@test.com?bcc=evil@test.com")).toBeNull();
    expect(sanitizeMailtoHref("javascript:alert(1)")).toBeNull();
  });

  it("sanitiza handles de Instagram y bloquea path traversal o esquemas", () => {
    expect(sanitizeInstagramHref("@inmobiliaria.norte")).toEqual({
      username: "inmobiliaria.norte",
      href: "https://instagram.com/inmobiliaria.norte",
    });
    expect(
      sanitizeInstagramHref("https://instagram.com/broker_ar/extra")
    ).toEqual({
      username: "broker_ar",
      href: "https://instagram.com/broker_ar",
    });
    expect(sanitizeInstagramHref("../../phishing")).toBeNull();
    expect(sanitizeInstagramHref("javascript:alert(1)")).toBeNull();
  });

  it("permite únicamente http/https en URLs externas y bloquea javascript:/data:", () => {
    expect(
      sanitizeExternalHttpUrl("https://storage.supabase.co/signed/doc.pdf?t=1")
    ).toBe("https://storage.supabase.co/signed/doc.pdf?t=1");
    expect(sanitizeExternalHttpUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeExternalHttpUrl("data:text/html,<script>1</script>")).toBeNull();
    expect(sanitizeExternalHttpUrl("vbscript:msgbox(1)")).toBeNull();
    expect(sanitizeExternalHttpUrl("file:///etc/passwd")).toBeNull();
  });
});

describe("money — tope exacto NUMERIC(14,2) y rechazo de NaN/Infinity", () => {
  it("acepta hasta MAX_MONEY_AMOUNT y rechaza desbordamientos, negativos y no finitos", () => {
    expect(parseLocalizedMoneyInput(MAX_MONEY_AMOUNT)).toBe(MAX_MONEY_AMOUNT);
    expect(parseLocalizedMoneyInput("1.250.000,50")).toBe(1250000.5);
    expect(parseLocalizedMoneyInput(MAX_MONEY_AMOUNT + 1)).toBeNull();
    expect(parseLocalizedMoneyInput("9999999999999.99")).toBeNull();
    expect(parseLocalizedMoneyInput(Number.NaN)).toBeNull();
    expect(parseLocalizedMoneyInput(Number.POSITIVE_INFINITY)).toBeNull();
    expect(parseLocalizedMoneyInput(-50)).toBeNull();
  });
});
