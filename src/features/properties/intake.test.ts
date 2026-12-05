import { describe, expect, it } from "vitest";
import {
  buildSuggestedPropertyTitle,
  coerceExternalDraftRecord,
  formatLocalizedMoneyInput,
  formatPropertyCommercialShareText,
  getMissingPropertyIntakeFields,
  normalizePropertyIntakeToPayload,
  parseLocalizedMoneyInput,
  propertyIntakeDraftSchema,
} from "./intake";
import { createPropertySchema } from "./schema";

describe("properties intake — localized money parser (AR / LATAM / US / WhatsApp)", () => {
  it("parsea correctamente montos con punto de miles sin truncar decimales", () => {
    expect(parseLocalizedMoneyInput("900.000")).toBe(900000);
    expect(parseLocalizedMoneyInput("175.500")).toBe(175500);
    expect(parseLocalizedMoneyInput("1.250.000")).toBe(1250000);
    expect(parseLocalizedMoneyInput("1.250.000,50")).toBe(1250000.5);
  });

  it("parsea correctamente montos con formato US y números sin separadores", () => {
    expect(parseLocalizedMoneyInput("900,000")).toBe(900000);
    expect(parseLocalizedMoneyInput("1,250,000.50")).toBe(1250000.5);
    expect(parseLocalizedMoneyInput("540000")).toBe(540000);
    expect(parseLocalizedMoneyInput("175.50")).toBe(175.5);
    expect(parseLocalizedMoneyInput("175,50")).toBe(175.5);
    expect(parseLocalizedMoneyInput(900000)).toBe(900000);
  });

  it("parsea expresiones de WhatsApp con prefijos de moneda y abreviaturas", () => {
    expect(parseLocalizedMoneyInput("ARS $ 900.000")).toBe(900000);
    expect(parseLocalizedMoneyInput("USD 185.000")).toBe(185000);
    expect(parseLocalizedMoneyInput("850 mil")).toBe(850000);
    expect(parseLocalizedMoneyInput("175,5 mil")).toBe(175500);
    expect(parseLocalizedMoneyInput("850k")).toBe(850000);
    expect(parseLocalizedMoneyInput("1,5 millones")).toBe(1500000);
  });

  it("devuelve null ante cadenas vacías, negativas o no numéricas", () => {
    expect(parseLocalizedMoneyInput("")).toBeNull();
    expect(parseLocalizedMoneyInput("   ")).toBeNull();
    expect(parseLocalizedMoneyInput("-500")).toBeNull();
    expect(parseLocalizedMoneyInput("a consultar")).toBeNull();
  });

  it("mantiene round-trip exacto con formatLocalizedMoneyInput", () => {
    const arsStr = formatLocalizedMoneyInput(900000, "ARS");
    expect(parseLocalizedMoneyInput(arsStr)).toBe(900000);

    const usdStr = formatLocalizedMoneyInput(185500, "USD");
    expect(parseLocalizedMoneyInput(usdStr)).toBe(185500);

    const centsStr = formatLocalizedMoneyInput(1250000.5, "ARS");
    expect(parseLocalizedMoneyInput(centsStr)).toBe(1250000.5);
  });
});

describe("properties intake — defaults, aliases & normalization (UI + n8n)", () => {
  it("aplica defaults de organización AR (m2, ARS), parsea precios formateados y genera título", () => {
    const payload = normalizePropertyIntakeToPayload(
      {
        operationIntent: "rent",
        propertyType: "apartment",
        neighborhood: "Palermo",
        addressLine: "Gorriti 4820",
        rooms: 3,
        price: "900.000",
        expensesAmount: "175.500",
      },
      { country: "AR", currency: "ARS", city: "CABA" }
    );

    expect(payload.country).toBe("AR");
    expect(payload.currency).toBe("ARS");
    expect(payload.areaUnit).toBe("m2");
    expect(payload.city).toBe("CABA");
    expect(payload.price).toBe(900000);
    expect(payload.expensesAmount).toBe(175500);
    expect(payload.operationType).toBe("rent");
    expect(payload.status).toBe("available");
    expect(payload.title).toBe("Departamento 3 amb · Palermo");
    expect(createPropertySchema.safeParse(payload).success).toBe(true);
  });

  it("normaliza payload snake_case y alias en español provenientes de n8n / WhatsApp", () => {
    const draft = coerceExternalDraftRecord({
      operation_intent: "Alquiler",
      property_type: "Depto",
      address_line: "Av. Santa Fe 3200",
      neighborhood: "Palermo",
      price: "850 mil",
      expenses_amount: "120.000",
      currency: "pesos",
      rooms: "3",
      total_area: "78,5 m2",
      media: [
        {
          url: "https://cdn.example.com/foto1.jpg",
          mime_type: "image/jpeg",
          is_cover: true,
        },
      ],
    });

    const parsedDraft = propertyIntakeDraftSchema.parse(draft);
    expect(parsedDraft.media?.length).toBe(1);
    expect(parsedDraft.media?.[0]?.isCover).toBe(true);

    const payload = normalizePropertyIntakeToPayload(draft, {
      country: "AR",
      currency: "USD",
    });

    expect(payload.operationType).toBe("rent");
    expect(payload.propertyType).toBe("apartment");
    expect(payload.currency).toBe("ARS");
    expect(payload.price).toBe(850000);
    expect(payload.expensesAmount).toBe(120000);
    expect(payload.rooms).toBe(3);
    expect(payload.totalArea).toBe(78.5);
    expect(createPropertySchema.safeParse(payload).success).toBe(true);
  });

  it("aplica defaults de organización US (sqft, USD) y respeta título explícito", () => {
    const payload = normalizePropertyIntakeToPayload(
      {
        title: "Brickell Bayfront Condo",
        operationIntent: "sale",
        propertyType: "apartment",
        neighborhood: "Brickell",
        price: "540,000",
        totalArea: 1180,
      },
      { country: "US", currency: "USD", city: "Miami" }
    );

    expect(payload.country).toBe("US");
    expect(payload.currency).toBe("USD");
    expect(payload.areaUnit).toBe("sqft");
    expect(payload.price).toBe(540000);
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

  it("reconoce precios formateados como texto y devuelve [] al completar", () => {
    const partial = getMissingPropertyIntakeFields({
      operationIntent: "rent",
      propertyType: "apartment",
    });
    expect(partial.map((item) => item.field)).toEqual(["location", "price"]);

    const complete = getMissingPropertyIntakeFields({
      operationIntent: "rent",
      propertyType: "apartment",
      neighborhood: "Belgrano",
      price: "900.000",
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
