import { describe, expect, it } from "vitest";
import {
  assertOrganizationStoragePath,
  assertRelativeStoragePath,
} from "./index";

describe("Storage path guards — anti-traversal y aislamiento multi-tenant", () => {
  it("acepta rutas relativas válidas y bloquea traversal, backslashes, encoding y esquemas URI", () => {
    expect(
      assertRelativeStoragePath("org-123/properties/prop-1/foto.webp")
    ).toBe("org-123/properties/prop-1/foto.webp");

    const invalidPaths = [
      "",
      "   ",
      "/org-123/foto.jpg",
      ".hidden/foto.jpg",
      "../org-other/foto.jpg",
      "org-123/../org-other/foto.jpg",
      "org-123\\properties\\foto.jpg",
      "org-123//properties/foto.jpg",
      "org-123/%2e%2e/org-other/foto.jpg",
      "org-123/%2fsecret.pdf",
      "org-123/%5csecret.pdf",
      "https://evil.com/file.pdf",
      "javascript:alert(1)",
      "org-123/file\u0000.pdf",
    ];

    for (const bad of invalidPaths) {
      expect(() => assertRelativeStoragePath(bad)).toThrow();
    }
  });

  it("exige que el storage_path comience estrictamente con el prefijo de la organización", () => {
    const orgA = "11111111-1111-4111-8111-111111111111";
    const orgB = "22222222-2222-4222-8222-222222222222";

    expect(
      assertOrganizationStoragePath(`${orgA}/receipts/doc.pdf`, orgA)
    ).toBe(`${orgA}/receipts/doc.pdf`);

    expect(() =>
      assertOrganizationStoragePath(`${orgB}/receipts/doc.pdf`, orgA)
    ).toThrow();
    expect(() =>
      assertOrganizationStoragePath(`${orgA}-other/receipts/doc.pdf`, orgA)
    ).toThrow();
    expect(() =>
      assertOrganizationStoragePath(`receipts/${orgA}/doc.pdf`, orgA)
    ).toThrow();
  });
});
