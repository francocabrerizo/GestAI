import { describe, expect, it } from "vitest";
import { sanitizeNextPath } from "./domain";

describe("sanitizeNextPath — prevención de Open Redirect", () => {
  it("preserva rutas internas relativas seguras con query y hash", () => {
    expect(sanitizeNextPath("/properties")).toBe("/properties");
    expect(sanitizeNextPath("/chat?conversationId=abc-123")).toBe(
      "/chat?conversationId=abc-123"
    );
    expect(sanitizeNextPath("/leases?tab=active#top")).toBe(
      "/leases?tab=active#top"
    );
  });

  it("bloquea redirecciones externas, protocol-relative, backslash bypass y rutas de auth", () => {
    const blocked = [
      null,
      undefined,
      "",
      "https://evil.com",
      "http://evil.com/properties",
      "//evil.com",
      "///evil.com",
      "/\\evil.com",
      "/\\\\evil.com",
      "/\t/evil.com",
      "/\n/evil.com",
      "javascript:alert(1)",
      "/login",
      "/login?next=/properties",
      "/register",
      "/change-password",
    ];

    for (const candidate of blocked) {
      expect(sanitizeNextPath(candidate)).toBe("/");
    }
  });
});
