import { z } from "zod";
import type {
  AreaUnit,
  Currency,
  PropertyOperationType,
  PropertyStatus,
  Region,
} from "@/shared/db/types";
import { formatMoney } from "@/shared/lib/format";
import {
  formatAreaShort,
  PROPERTY_CATEGORY_LABELS,
  PROPERTY_TYPE_LABELS,
  VALID_STATUSES_BY_OPERATION,
  type PropertyListItem,
  type PropertyOperationIntent,
  type PropertyTypeValue,
} from "./domain";
import {
  createPropertySchema,
  propertyOperationEnum,
  propertyStatusEnum,
  propertyTypeEnum,
  type CreatePropertyInput,
} from "./schema";

export interface PropertyIntakeOrgDefaults {
  country: Region;
  currency: Currency;
  city?: string | null;
  areaUnit?: AreaUnit;
}

export interface MissingPropertyIntakeField {
  field: "operation" | "propertyType" | "location" | "price";
  label: string;
  question: string;
}

export const propertyIntakeMediaItemSchema = z
  .object({
    url: z.string().trim().url("URL de imagen/archivo inválida.").optional(),
    base64: z.string().trim().min(10, "Contenido base64 inválido.").optional(),
    mimeType: z.string().trim().max(100).optional(),
    filename: z.string().trim().max(180).optional(),
    isCover: z.boolean().optional(),
  })
  .refine((item) => Boolean(item.url || item.base64), {
    message: "Cada archivo en media debe incluir una URL o contenido base64.",
  });

export type PropertyIntakeMediaItem = z.infer<
  typeof propertyIntakeMediaItemSchema
>;

/**
 * Parser robusto de montos en formato LATAM/Argentina y Estados Unidos,
 * además de atajos conversacionales de WhatsApp ("850 mil", "1,5 millones"):
 * - "900.000" -> 900000
 * - "175.500" -> 175500
 * - "1.250.000,50" -> 1250000.5
 * - "900,000" -> 900000
 * - "1,250,000.50" -> 1250000.5
 * - "540000" -> 540000
 * - "175.50" -> 175.5
 * - "850 mil" / "850k" -> 850000
 */
export function parseLocalizedMoneyInput(
  raw: string | number | null | undefined
): number | null {
  if (raw === null || raw === undefined) return null;

  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) return null;
    return Math.round(raw * 100) / 100;
  }

  let text = String(raw).trim();
  if (!text) return null;

  // Rechazar negativos explícitos
  if (/^\s*-/.test(text)) return null;

  // Quitar prefijos/símbolos monetarios frecuentes
  text = text
    .replace(/\b(ARS|USD|US\$|U\$S|PESOS|DOLARES|DÓLARES)\b/gi, "")
    .replace(/US\$|U\$S|\$|€/gi, "")
    .trim();

  if (!text) return null;

  // Detectar multiplicadores conversacionales ("850 mil", "850k", "1,5 millones", "1.5M")
  let multiplier = 1;
  const shorthandMatch = text.match(
    /^([0-9.,\s]+)\s*(mil|k|millones|millón|millon|m)$/i
  );
  if (shorthandMatch) {
    text = shorthandMatch[1].trim();
    const unit = shorthandMatch[2].toLowerCase();
    if (unit === "mil" || unit === "k") {
      multiplier = 1_000;
    } else {
      multiplier = 1_000_000;
    }
  }

  // Limpiar espacios internos entre dígitos (ej. "900 000")
  const compact = text.replace(/\s+/g, "");
  if (!/^[0-9]+(?:[.,][0-9]+)*$/.test(compact)) {
    return null;
  }

  const hasDot = compact.includes(".");
  const hasComma = compact.includes(",");
  let normalizedNumberStr = compact;

  if (hasDot && hasComma) {
    // El último separador es decimal; el anterior es separador de miles
    const lastDot = compact.lastIndexOf(".");
    const lastComma = compact.lastIndexOf(",");
    if (lastComma > lastDot) {
      // Ej. "1.250.000,50"
      normalizedNumberStr = compact.replace(/\./g, "").replace(",", ".");
    } else {
      // Ej. "1,250,000.50"
      normalizedNumberStr = compact.replace(/,/g, "");
    }
  } else if (hasDot) {
    const parts = compact.split(".");
    if (parts.length > 2) {
      // Múltiples puntos -> separador de miles ("1.250.000")
      const allThousands = parts.slice(1).every((seg) => seg.length === 3);
      if (!allThousands) return null;
      normalizedNumberStr = parts.join("");
    } else {
      const [intPart, fracPart] = parts;
      // Si hay multiplicador ("1.5 millones" / "175.5 mil"), un único punto es decimal
      // salvo que sea exactamente 3 dígitos y > 0 sin multiplicador ("900.000", "175.500")
      if (
        multiplier === 1 &&
        fracPart.length === 3 &&
        intPart.length >= 1 &&
        !/^0+$/.test(intPart)
      ) {
        normalizedNumberStr = `${intPart}${fracPart}`;
      } else {
        normalizedNumberStr = `${intPart}.${fracPart}`;
      }
    }
  } else if (hasComma) {
    const parts = compact.split(",");
    if (parts.length > 2) {
      // Múltiples comas -> separador de miles ("1,250,000")
      const allThousands = parts.slice(1).every((seg) => seg.length === 3);
      if (!allThousands) return null;
      normalizedNumberStr = parts.join("");
    } else {
      const [intPart, fracPart] = parts;
      if (
        multiplier === 1 &&
        fracPart.length === 3 &&
        intPart.length >= 1 &&
        !/^0+$/.test(intPart)
      ) {
        normalizedNumberStr = `${intPart}${fracPart}`;
      } else {
        normalizedNumberStr = `${intPart}.${fracPart}`;
      }
    }
  }

  const parsed = Number(normalizedNumberStr) * multiplier;
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 100) / 100;
}

/**
 * Formatea un valor numérico guardado para editarlo cómodamente en un input de texto
 * según la moneda elegida (ej. 900000 ARS -> "900.000", 185000 USD -> "185,000").
 */
export function formatLocalizedMoneyInput(
  amount: number | null | undefined,
  currency: Currency
): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return "";
  }
  const hasCents = Math.abs(amount % 1) > 0.001;
  const locale = currency === "ARS" ? "es-AR" : "en-US";
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  }).format(amount);
}

/**
 * Parsea superficies tolerando coma decimal o sufijos ("82,5", "82.5 m2", "1,250 sqft").
 */
export function parseLocalizedAreaInput(
  raw: string | number | null | undefined
): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw >= 0 ? Math.round(raw * 100) / 100 : null;
  }
  const cleaned = String(raw)
    .replace(/\b(m2|m²|mts2|mts|sqft|sq\.?\s*ft\.?|ft2)\b/gi, "")
    .trim();
  return parseLocalizedMoneyInput(cleaned);
}

function normalizeOperationAlias(
  raw: unknown
): PropertyOperationIntent | undefined {
  if (typeof raw !== "string") return undefined;
  const val = raw
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (!val) return undefined;
  if (val === "rent" || val === "alquiler" || val === "alquilar" || val === "renta") {
    return "rent";
  }
  if (val === "sale" || val === "venta" || val === "vender") {
    return "sale";
  }
  if (val === "purchased" || val === "comprada" || val === "compra" || val === "comprado") {
    return "purchased";
  }
  return undefined;
}

function normalizePropertyTypeAlias(raw: unknown): PropertyTypeValue | undefined {
  if (typeof raw !== "string") return undefined;
  const val = raw
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (!val) return undefined;
  if (
    val === "apartment" ||
    val === "departamento" ||
    val === "depto" ||
    val === "dpto" ||
    val === "condo" ||
    val === "piso" ||
    val === "monoambiente"
  ) {
    return "apartment";
  }
  if (val === "house" || val === "casa" || val === "chalet" || val === "duplex") {
    return "house";
  }
  if (val === "ph") return "ph";
  if (
    val === "commercial" ||
    val === "local" ||
    val === "local comercial" ||
    val === "galpon" ||
    val === "fondo de comercio"
  ) {
    return "commercial";
  }
  if (val === "office" || val === "oficina" || val === "consultorio") {
    return "office";
  }
  if (val === "land" || val === "terreno" || val === "lote" || val === "campo") {
    return "land";
  }
  if (val === "other" || val === "otro" || val === "cochera") {
    return "other";
  }
  return undefined;
}

function normalizeCurrencyAlias(raw: unknown): Currency | undefined {
  if (typeof raw !== "string") return undefined;
  const val = raw
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (!val) return undefined;
  if (val === "usd" || val === "us$" || val === "u$s" || val === "dolar" || val === "dolares") {
    return "USD";
  }
  if (val === "ars" || val === "pesos" || val === "peso" || val === "$") {
    return "ARS";
  }
  return undefined;
}

function normalizeAreaUnitAlias(raw: unknown): AreaUnit | undefined {
  if (typeof raw !== "string") return undefined;
  const val = raw.trim().toLowerCase();
  if (!val) return undefined;
  if (val === "sqft" || val === "ft2" || val === "sq ft") return "sqft";
  if (val === "m2" || val === "m²" || val === "mts2") return "m2";
  return undefined;
}

const optionalTrimmedString = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .nullable()
    .optional()
    .transform((val) => {
      if (typeof val !== "string") return undefined;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    });

const optionalUuid = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((val) => {
    if (!val) return null;
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  })
  .pipe(z.string().uuid("Identificador inválido.").nullable());

const localizedMoneyField = z
  .union([z.number(), z.string()])
  .nullable()
  .optional()
  .transform((val, ctx) => {
    if (val === null || val === undefined) return null;
    if (typeof val === "string" && val.trim() === "") return null;
    const parsed = parseLocalizedMoneyInput(val);
    if (parsed === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Ingresa un monto válido (ej. 900.000 o 175.500).",
      });
      return z.NEVER;
    }
    return parsed;
  });

const localizedAreaField = z
  .union([z.number(), z.string()])
  .nullable()
  .optional()
  .transform((val, ctx) => {
    if (val === null || val === undefined) return null;
    if (typeof val === "string" && val.trim() === "") return null;
    const parsed = parseLocalizedAreaInput(val);
    if (parsed === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Ingresa una superficie válida.",
      });
      return z.NEVER;
    }
    return parsed;
  });

const optionalIntField = z
  .union([z.number(), z.string()])
  .nullable()
  .optional()
  .transform((val, ctx) => {
    if (val === null || val === undefined) return null;
    if (typeof val === "string" && val.trim() === "") return null;
    const num = typeof val === "number" ? val : Number(val.trim());
    if (!Number.isInteger(num) || num < 0 || num > 99) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Ingresa un número entero entre 0 y 99.",
      });
      return z.NEVER;
    }
    return num;
  });

/**
 * Borrador parcial y tolerante para el alta guiada de propiedades.
 * Comparte contrato con:
 * - Asistente de 3 pasos en `/properties`
 * - Propuestas de Gest AI (`ai_action_proposals` -> `create_property`)
 * - Endpoint servidor-a-servidor para publicación desde WhatsApp vía n8n
 */
export const propertyIntakeDraftSchema = z.object({
  title: optionalTrimmedString(160),
  code: optionalTrimmedString(40),
  description: optionalTrimmedString(2000),
  propertyType: z
    .preprocess((v) => normalizePropertyTypeAlias(v) ?? v, propertyTypeEnum)
    .optional(),
  operationIntent: z
    .preprocess(
      (v) => normalizeOperationAlias(v) ?? v,
      z.enum(["rent", "sale", "purchased"])
    )
    .optional(),
  operationType: z
    .preprocess((v) => {
      const alias = normalizeOperationAlias(v);
      if (alias === "purchased") return "sale";
      return alias ?? v;
    }, propertyOperationEnum)
    .optional(),
  status: propertyStatusEnum.optional(),
  ownerContactId: optionalUuid.optional(),
  assignedAgentId: optionalUuid.optional(),
  addressLine: optionalTrimmedString(200),
  neighborhood: optionalTrimmedString(100),
  city: optionalTrimmedString(100),
  stateProvince: optionalTrimmedString(100),
  country: z.enum(["AR", "US"]).optional(),
  price: localizedMoneyField,
  expensesAmount: localizedMoneyField,
  currency: z
    .preprocess((v) => normalizeCurrencyAlias(v) ?? v, z.enum(["USD", "ARS"]))
    .optional(),
  rooms: optionalIntField,
  bedrooms: optionalIntField,
  bathrooms: optionalIntField,
  totalArea: localizedAreaField,
  coveredArea: localizedAreaField,
  areaUnit: z
    .preprocess((v) => normalizeAreaUnitAlias(v) ?? v, z.enum(["m2", "sqft"]))
    .optional(),
  media: z.array(propertyIntakeMediaItemSchema).max(20).optional(),
});

export type PropertyIntakeDraftInput = z.input<typeof propertyIntakeDraftSchema>;
export type PropertyIntakeDraft = z.output<typeof propertyIntakeDraftSchema>;

/**
 * Convierte un objeto JSON de n8n (snake_case o camelCase) a `PropertyIntakeDraftInput`.
 */
export function coerceExternalDraftRecord(
  raw: Record<string, unknown>
): PropertyIntakeDraftInput {
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      if (raw[k] !== undefined && raw[k] !== null && raw[k] !== "") {
        return raw[k];
      }
    }
    return undefined;
  };

  const rawMedia = Array.isArray(raw.media)
    ? raw.media.map((item) => {
        if (!item || typeof item !== "object") return item;
        const m = item as Record<string, unknown>;
        return {
          url: m.url,
          base64: m.base64,
          mimeType: m.mimeType ?? m.mime_type,
          filename: m.filename ?? m.file_name,
          isCover: m.isCover ?? m.is_cover,
        };
      })
    : undefined;

  return {
    title: pick("title") as string | undefined,
    code: pick("code") as string | undefined,
    description: pick("description") as string | undefined,
    propertyType: pick("propertyType", "property_type") as
      | PropertyTypeValue
      | undefined,
    operationIntent: pick("operationIntent", "operation_intent", "operation") as
      | PropertyOperationIntent
      | undefined,
    operationType: pick("operationType", "operation_type") as
      | PropertyOperationType
      | undefined,
    status: pick("status") as PropertyStatus | undefined,
    ownerContactId: pick("ownerContactId", "owner_contact_id") as
      | string
      | undefined,
    assignedAgentId: pick("assignedAgentId", "assigned_agent_id") as
      | string
      | undefined,
    addressLine: pick("addressLine", "address_line", "address") as
      | string
      | undefined,
    neighborhood: pick("neighborhood", "barrio", "zone") as string | undefined,
    city: pick("city", "ciudad") as string | undefined,
    stateProvince: pick("stateProvince", "state_province", "province") as
      | string
      | undefined,
    country: pick("country") as Region | undefined,
    price: pick("price", "precio") as string | number | undefined,
    expensesAmount: pick("expensesAmount", "expenses_amount", "expensas") as
      | string
      | number
      | undefined,
    currency: pick("currency", "moneda") as Currency | undefined,
    rooms: pick("rooms", "ambientes") as string | number | undefined,
    bedrooms: pick("bedrooms", "dormitorios") as string | number | undefined,
    bathrooms: pick("bathrooms", "banos", "baños") as
      | string
      | number
      | undefined,
    totalArea: pick("totalArea", "total_area", "superficie_total") as
      | string
      | number
      | undefined,
    coveredArea: pick("coveredArea", "covered_area", "superficie_cubierta") as
      | string
      | number
      | undefined,
    areaUnit: pick("areaUnit", "area_unit") as AreaUnit | undefined,
    media: rawMedia as PropertyIntakeMediaItem[] | undefined,
  };
}

export function resolveOperationAndStatus(draft: {
  operationIntent?: PropertyOperationIntent;
  operationType?: PropertyOperationType;
  status?: PropertyStatus;
}): {
  operationType: PropertyOperationType;
  status: PropertyStatus;
} {
  let operationType: PropertyOperationType = "rent";
  let defaultStatus: PropertyStatus = "available";

  if (draft.operationIntent === "purchased") {
    operationType = "sale";
    defaultStatus = "purchased";
  } else if (draft.operationIntent === "sale") {
    operationType = "sale";
    defaultStatus = "available";
  } else if (draft.operationIntent === "rent") {
    operationType = "rent";
    defaultStatus = "available";
  } else if (draft.operationType === "sale") {
    operationType = "sale";
    defaultStatus = "available";
  } else if (draft.operationType === "rent") {
    operationType = "rent";
    defaultStatus = "available";
  }

  const allowed = VALID_STATUSES_BY_OPERATION[operationType];
  const status =
    draft.status && allowed.includes(draft.status)
      ? draft.status
      : defaultStatus;

  return { operationType, status };
}

export function buildSuggestedPropertyTitle(draft: {
  propertyType?: PropertyTypeValue;
  operationIntent?: PropertyOperationIntent;
  operationType?: PropertyOperationType;
  rooms?: number | null;
  neighborhood?: string | null;
  addressLine?: string | null;
  city?: string | null;
}): string {
  const typeLabel = draft.propertyType
    ? PROPERTY_TYPE_LABELS[draft.propertyType]
    : "Propiedad";

  const isResidential =
    !draft.propertyType ||
    draft.propertyType === "apartment" ||
    draft.propertyType === "house" ||
    draft.propertyType === "ph";

  const roomsSegment =
    isResidential && typeof draft.rooms === "number" && draft.rooms > 0
      ? ` ${draft.rooms} amb`
      : "";

  const locationSegment =
    draft.neighborhood?.trim() ||
    draft.addressLine?.trim() ||
    draft.city?.trim() ||
    "";

  if (locationSegment) {
    return `${typeLabel}${roomsSegment} · ${locationSegment}`.slice(0, 160);
  }

  const operationSuffix =
    draft.operationIntent === "purchased"
      ? "comprada"
      : draft.operationIntent === "sale" || draft.operationType === "sale"
        ? "en venta"
        : "en alquiler";

  return `${typeLabel}${roomsSegment} ${operationSuffix}`.slice(0, 160);
}

/**
 * Detecta en orden conversacional qué datos esenciales faltan para completar una ficha.
 * Pensada para guiar a un agente por WhatsApp (n8n) o al copiloto Gest AI paso a paso.
 */
export function getMissingPropertyIntakeFields(
  draft: PropertyIntakeDraftInput,
  options?: { allowPriceOnRequest?: boolean }
): MissingPropertyIntakeField[] {
  const missing: MissingPropertyIntakeField[] = [];

  const resolvedOp =
    normalizeOperationAlias(draft.operationIntent) ??
    normalizeOperationAlias(draft.operationType);
  if (!resolvedOp) {
    missing.push({
      field: "operation",
      label: "Operación",
      question: "¿Es para alquiler, venta o una propiedad comprada?",
    });
  }

  const resolvedType = normalizePropertyTypeAlias(draft.propertyType);
  if (!resolvedType) {
    missing.push({
      field: "propertyType",
      label: "Tipo de inmueble",
      question:
        "¿Qué tipo de inmueble es? (departamento, casa, PH, local, oficina o terreno)",
    });
  }

  const hasAddress = Boolean(draft.addressLine?.trim());
  const hasNeighborhood = Boolean(draft.neighborhood?.trim());
  if (!hasAddress && !hasNeighborhood) {
    missing.push({
      field: "location",
      label: "Ubicación",
      question: "¿Cuál es la dirección y el barrio o zona de la propiedad?",
    });
  }

  if (!options?.allowPriceOnRequest) {
    const parsedPrice = parseLocalizedMoneyInput(draft.price);
    if (parsedPrice === null) {
      missing.push({
        field: "price",
        label: "Precio",
        question: "¿Cuál es el precio publicado y en qué moneda (USD o ARS)?",
      });
    }
  }

  return missing;
}

/**
 * Normaliza un borrador parcial (del asistente de 3 pasos, Gest AI o bot de WhatsApp vía n8n)
 * aplicando los valores por defecto de la inmobiliaria y devolviendo un payload listo
 * para `createPropertyAction` / `createPropertySchema`.
 */
export function normalizePropertyIntakeToPayload(
  rawDraft: PropertyIntakeDraftInput,
  orgDefaults: PropertyIntakeOrgDefaults
): CreatePropertyInput {
  const draft = propertyIntakeDraftSchema.parse(rawDraft);

  const country: Region = draft.country ?? orgDefaults.country;
  const currency: Currency = draft.currency ?? orgDefaults.currency;
  const areaUnit: AreaUnit =
    draft.areaUnit ?? orgDefaults.areaUnit ?? (country === "US" ? "sqft" : "m2");
  const propertyType: PropertyTypeValue = draft.propertyType ?? "apartment";
  const city = draft.city ?? (orgDefaults.city?.trim() || undefined);

  const { operationType, status } = resolveOperationAndStatus({
    operationIntent: draft.operationIntent,
    operationType: draft.operationType,
    status: draft.status,
  });

  const explicitTitle = draft.title?.trim();
  const title =
    explicitTitle && explicitTitle.length >= 3
      ? explicitTitle
      : buildSuggestedPropertyTitle({
          propertyType,
          operationIntent: draft.operationIntent,
          operationType,
          rooms: draft.rooms,
          neighborhood: draft.neighborhood,
          addressLine: draft.addressLine,
          city,
        });

  return createPropertySchema.parse({
    title,
    code: draft.code ?? "",
    description: draft.description ?? "",
    propertyType,
    operationType,
    status,
    ownerContactId: draft.ownerContactId ?? null,
    assignedAgentId: draft.assignedAgentId ?? null,
    addressLine: draft.addressLine ?? "",
    neighborhood: draft.neighborhood ?? "",
    city: city ?? "",
    stateProvince: draft.stateProvince ?? "",
    country,
    price: draft.price ?? null,
    expensesAmount: draft.expensesAmount ?? null,
    currency,
    rooms: draft.rooms ?? null,
    bedrooms: draft.bedrooms ?? null,
    bathrooms: draft.bathrooms ?? null,
    totalArea: draft.totalArea ?? null,
    coveredArea: draft.coveredArea ?? null,
    areaUnit,
  });
}

/**
 * Genera una ficha comercial limpia y lista para pegar en WhatsApp (RF-06).
 */
export function formatPropertyCommercialShareText(
  property: Pick<
    PropertyListItem,
    | "title"
    | "category"
    | "propertyType"
    | "addressLine"
    | "neighborhood"
    | "city"
    | "rooms"
    | "bedrooms"
    | "bathrooms"
    | "totalArea"
    | "coveredArea"
    | "areaUnit"
    | "price"
    | "expensesAmount"
    | "currency"
    | "description"
  >
): string {
  const lines: string[] = [];

  lines.push(
    `*${property.title}* (${PROPERTY_CATEGORY_LABELS[property.category]})`
  );

  const location = [property.addressLine, property.neighborhood, property.city]
    .filter((part): part is string => Boolean(part && part.trim()))
    .join(" · ");
  if (location) {
    lines.push(`Ubicación: ${location}`);
  }

  const specs: string[] = [];
  if (property.rooms !== null && property.rooms > 0) {
    specs.push(`${property.rooms} amb`);
  }
  if (property.bedrooms !== null && property.bedrooms > 0) {
    specs.push(
      `${property.bedrooms} ${property.bedrooms === 1 ? "dorm" : "dorms"}`
    );
  }
  if (property.bathrooms !== null && property.bathrooms > 0) {
    specs.push(
      `${property.bathrooms} ${property.bathrooms === 1 ? "baño" : "baños"}`
    );
  }
  const areaShort = formatAreaShort(property.totalArea, property.areaUnit);
  if (areaShort) {
    specs.push(areaShort);
  }
  if (specs.length > 0) {
    lines.push(`Características: ${specs.join(" · ")}`);
  }

  const priceLine =
    property.price !== null
      ? formatMoney(property.price, property.currency)
      : "Consultar";
  const expensesSuffix =
    property.expensesAmount !== null && property.expensesAmount > 0
      ? ` (+ expensas ${formatMoney(property.expensesAmount, property.currency)})`
      : "";
  lines.push(`Valor: ${priceLine}${expensesSuffix}`);

  if (property.description?.trim()) {
    const cleanDesc = property.description.trim().replace(/\s+/g, " ");
    const snippet =
      cleanDesc.length > 180 ? `${cleanDesc.slice(0, 177)}...` : cleanDesc;
    lines.push(snippet);
  }

  return lines.join("\n");
}
