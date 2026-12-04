import { describe, expect, it } from "vitest";
import {
  buildSuggestedPropertyTitle,
  formatPropertyCommercialShareText,
  getMissingPropertyIntakeFields,
  normalizePropertyIntakeToPayload,
} from "./intake";
import { createPropertySchema } from "./schema";

describe("properties intake — defaults & normalization", () => {
  it("aplica defaults de organización AR (m2, ARS) y genera título automático", () => {
    const payload = normalizePropertyIntakeToPayload(
      {
        operationIntent: "rent",
        propertyType: "apartment",
        neighborhood: "Palermo",
        addressLine: "Gorriti 4820",
        rooms: 3,
        price: 850000,
      },
      { country: "AR", currency: "ARS", city: "CABA" }
    );

    expect(payload.country).toBe("AR");
    expect(payload.currency).toBe("ARS");
    expect(payload.areaUnit).toBe("m2");
    expect(payload.city).toBe("CABA");
    expect(payload.operationType).toBe("rent");
    expect(payload.status).toBe("available");
    expect(payload.title).toBe("Departamento 3 amb · Palermo");
    expect(createPropertySchema.safeParse(payload).success).toBe(true);
  });

  it("aplica defaults de organización US (sqft, USD) y respeta título explícito", () => {
    const payload = normalizePropertyIntakeToPayload(
      {
        title: "Brickell Bayfront Condo",
        operationIntent: "sale",
        propertyType: "apartment",
        neighborhood: "Brickell",
        price: 540000,
        totalArea: 1180,
      },
      { country: "US", currency: "USD", city: "Miami" }
    );

    expect(payload.country).toBe("US");
    expect(payload.currency).toBe("USD");
    expect(payload.areaUnit).toBe("sqft");
    expect(payload.title).toBe("Brickell Bayfront Condo");
    expect(payload.operationType).toBe("sale");
    expect(payload.status).toBe("available");
    expect(createPropertySchema.safeParse(payload).success).toBe(true);
  });

  it("resuelve intención 'purchased' como operationType sale + status purchased", () => {
    const payload = normalizePropertyIntakeToPayload(
      {
        operationIntent: "purchased",
        propertyType: "house",
        addressLine: "Av. Libertador 1200",
        price: 310000,
      },
      { country: "AR", currency: "USD" }
    );

    expect(payload.operationType).toBe("sale");
    expect(payload.status).toBe("purchased");
    expect(createPropertySchema.safeParse(payload).success).toBe(true);
  });

  it("corrige automáticamente estados incoherentes entre alquiler y venta", () => {
    const rentWithSold = normalizePropertyIntakeToPayload(
      {
        operationIntent: "rent",
        status: "sold",
        propertyType: "ph",
        neighborhood: "Colegiales",
      },
      { country: "AR", currency: "USD" }
    );
    expect(rentWithSold.operationType).toBe("rent");
    expect(rentWithSold.status).toBe("available");

    const saleWithRented = normalizePropertyIntakeToPayload(
      {
        operationIntent: "sale",
        status: "rented",
        propertyType: "office",
        neighborhood: "Retiro",
      },
      { country: "AR", currency: "USD" }
    );
    expect(saleWithRented.operationType).toBe("sale");
    expect(saleWithRented.status).toBe("available");
  });

  it("genera títulos limpios incluso sin ambientes ni barrio", () => {
    expect(
      buildSuggestedPropertyTitle({
        propertyType: "commercial",
        operationIntent: "rent",
        addressLine: "Av. Santa Fe 2100",
      })
    ).toBe("Local · Av. Santa Fe 2100");

    expect(
      buildSuggestedPropertyTitle({
        propertyType: "land",
        operationIntent: "sale",
      })
    ).toBe("Terreno en venta");
  });
});

describe("properties intake — missing fields for conversational flow", () => {
  it("devuelve las 4 preguntas esenciales en orden cuando el borrador está vacío", () => {
    const missing = getMissingPropertyIntakeFields({});
    expect(missing.map((item) => item.field)).toEqual([
      "operation",
      "propertyType",
      "location",
      "price",
    ]);
    for (const item of missing) {
      expect(item.question.endsWith("?") || item.question.endsWith(")")).toBe(
        true
      );
    }
  });

  it("reduce preguntas conforme el usuario responde y devuelve [] al completar", () => {
    const partial = getMissingPropertyIntakeFields({
      operationIntent: "rent",
      propertyType: "apartment",
    });
    expect(partial.map((item) => item.field)).toEqual(["location", "price"]);

    const complete = getMissingPropertyIntakeFields({
      operationIntent: "rent",
      propertyType: "apartment",
      neighborhood: "Belgrano",
      price: 1200,
    });
    expect(complete).toEqual([]);
  });
});

describe("properties intake — commercial WhatsApp pitch", () => {
  it("formatea ficha prolija con precio, expensas, ubicación y unidad real", () => {
    const text = formatPropertyCommercialShareText({
      title: "Depto 3 amb con balcón · Palermo",
      category: "for_rent",
      propertyType: "apartment",
      addressLine: "Gorriti 4820",
      neighborhood: "Palermo",
      city: "CABA",
      rooms: 3,
      bedrooms: 2,
      bathrooms: 2,
      totalArea: 82,
      coveredArea: 74,
      areaUnit: "m2",
      price: 1200,
      expensesAmount: 150,
      currency: "USD",
      description: "Muy luminoso, cochera fija cubierta.",
    });

    expect(text).toContain("*Depto 3 amb con balcón · Palermo* (En alquiler)");
    expect(text).toContain("Ubicación: Gorriti 4820 · Palermo · CABA");
    expect(text).toContain("3 amb · 2 dorms · 2 baños · 82 m²");
    expect(text).toContain("Valor: $1,200 (+ expensas $150)");
    expect(text).toContain("Muy luminoso, cochera fija cubierta.");
  });

  it("muestra Consultar cuando no hay precio y usa sqft para propiedades US", () => {
    const text = formatPropertyCommercialShareText({
      title: "Casa en Coral Gables",
      category: "for_sale",
      propertyType: "house",
      addressLine: "420 Alhambra Cir",
      neighborhood: "Coral Gables",
      city: "Miami",
      rooms: null,
      bedrooms: 4,
      bathrooms: 3,
      totalArea: 2450,
      coveredArea: null,
      areaUnit: "sqft",
      price: null,
      expensesAmount: null,
      currency: "USD",
      description: null,
    });

    expect(text).toContain("4 dorms · 3 baños · 2,450 sqft");
    expect(text).toContain("Valor: Consultar");
  });
});
