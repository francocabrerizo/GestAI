import { describe, expect, it } from "vitest";
import {
  cleanContactTags,
  getMissingContactIntakeFields,
  normalizeContactIntakeToPayload,
  normalizeInstagramHandle,
  normalizePhoneToWhatsappId,
} from "./intake";
import { createContactSchema } from "./schema";

describe("contacts intake — helpers & normalization", () => {
  it("normaliza teléfonos humanos a whatsappId numérico limpio", () => {
    expect(normalizePhoneToWhatsappId("+54 9 11 5555-1234")).toBe(
      "5491155551234"
    );
    expect(normalizePhoneToWhatsappId("(305) 555-0199")).toBe("3055550199");
    expect(normalizePhoneToWhatsappId("123")).toBeUndefined();
    expect(normalizePhoneToWhatsappId("")).toBeUndefined();
  });

  it("limpia y deduplica etiquetas desde texto o arreglo", () => {
    expect(cleanContactTags(" VIP, #Palermo , vip, Crédito  hipotecario ")).toEqual(
      ["VIP", "Palermo", "Crédito hipotecario"]
    );
    expect(cleanContactTags(["Inversor", "inversor", "  "])).toEqual([
      "Inversor",
    ]);
  });

  it("normaliza handles de Instagram desde texto o URL", () => {
    expect(normalizeInstagramHandle("carolina.prop")).toBe("@carolina.prop");
    expect(normalizeInstagramHandle("@@broker_ba")).toBe("@broker_ba");
    expect(
      normalizeInstagramHandle("https://instagram.com/miami.homes/")
    ).toBe("@miami.homes");
    expect(normalizeInstagramHandle("   ")).toBeUndefined();
  });

  it("hereda moneda por defecto de la organización y deriva whatsappId automáticamente", () => {
    const payload = normalizeContactIntakeToPayload(
      {
        fullName: "Carolina Méndez",
        phone: "+54 9 11 4433-2211",
        contactRoles: ["owner", "owner"],
        tags: "VIP, Palermo, vip",
        instagramHandle: "carolina.m",
      },
      { currency: "ARS" }
    );

    expect(payload.fullName).toBe("Carolina Méndez");
    expect(payload.currency).toBe("ARS");
    expect(payload.whatsappId).toBe("5491144332211");
    expect(payload.instagramHandle).toBe("@carolina.m");
    expect(payload.contactRoles).toEqual(["owner"]);
    expect(payload.status).toBe("active");
    expect(payload.categoryTag).toBe("none");
    expect(payload.tags).toEqual(["VIP", "Palermo"]);
    expect(createContactSchema.safeParse(payload).success).toBe(true);
  });

  it("respeta whatsappId explícito y moneda USD cuando se indican", () => {
    const payload = normalizeContactIntakeToPayload(
      {
        fullName: "Martín Gómez",
        phone: "+1 305 555 8899",
        whatsappId: "13055550000",
        contactRoles: ["buyer"],
        categoryTag: "for_sale",
        budgetMin: 250000,
        budgetMax: 420000,
      },
      { currency: "USD" }
    );

    expect(payload.whatsappId).toBe("13055550000");
    expect(payload.currency).toBe("USD");
    expect(payload.budgetMin).toBe(250000);
    expect(payload.budgetMax).toBe(420000);
    expect(createContactSchema.safeParse(payload).success).toBe(true);
  });

  it("rechaza presupuesto máximo menor al mínimo con mensaje claro", () => {
    expect(() =>
      normalizeContactIntakeToPayload(
        {
          fullName: "Lucía Paredes",
          budgetMin: 300000,
          budgetMax: 150000,
        },
        { currency: "USD" }
      )
    ).toThrow(/presupuesto máximo/i);
  });

  it("parsea presupuestos localizados LATAM/US y atajos conversacionales sin romper separadores de miles", () => {
    const payload = normalizeContactIntakeToPayload(
      {
        fullName: "Sofía Benítez",
        phone: "+54 9 11 6677-8899",
        contactRoles: ["lead"],
        categoryTag: "for_rent",
        budgetMin: "900.000",
        budgetMax: "1.250.000,50",
        currency: "ARS",
      },
      { currency: "ARS" }
    );

    expect(payload.budgetMin).toBe(900000);
    expect(payload.budgetMax).toBe(1250000.5);

    const parsedDirect = createContactSchema.parse({
      fullName: "Diego Torres",
      contactRoles: ["buyer"],
      budgetMin: "175.500",
      budgetMax: "250 mil",
      currency: "USD",
    });

    expect(parsedDirect.budgetMin).toBe(175500);
    expect(parsedDirect.budgetMax).toBe(250000);

    const negativeCheck = createContactSchema.safeParse({
      fullName: "Error Negativo",
      contactRoles: ["lead"],
      budgetMin: "-50000",
    });
    expect(negativeCheck.success).toBe(false);
  });
});

describe("contacts intake — missing fields for conversational flow", () => {
  it("devuelve preguntas esenciales en español cuando el borrador está vacío", () => {
    const missing = getMissingContactIntakeFields({});
    expect(missing.map((m) => m.field)).toEqual([
      "fullName",
      "contact",
      "contactRoles",
    ]);
    for (const item of missing) {
      expect(item.question.length).toBeGreaterThan(10);
    }
  });

  it("solicita operación o presupuesto para leads/compradores y queda completo al recibirlo", () => {
    const leadPartial = getMissingContactIntakeFields({
      fullName: "Julián Ríos",
      phone: "+54 9 11 5555-8888",
      contactRoles: ["lead"],
    });
    expect(leadPartial.map((m) => m.field)).toEqual(["interest"]);

    const leadComplete = getMissingContactIntakeFields({
      fullName: "Julián Ríos",
      phone: "+54 9 11 5555-8888",
      contactRoles: ["lead"],
      categoryTag: "for_rent",
    });
    expect(leadComplete).toEqual([]);
  });

  it("no pide presupuesto cuando el contacto es propietario o proveedor", () => {
    const ownerComplete = getMissingContactIntakeFields({
      fullName: "Esteban Silva",
      email: "esteban@correo.com",
      contactRoles: ["owner"],
    });
    expect(ownerComplete).toEqual([]);
  });
});
