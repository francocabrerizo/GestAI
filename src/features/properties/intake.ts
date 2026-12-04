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

/**
 * Borrador parcial y tolerante para el alta guiada de propiedades.
 * Comparte contrato con:
 * - Asistente de 3 pasos en `/properties`
 * - Propuestas de Gest AI (`ai_action_proposals` -> `create_property`)
 * - Futuro flujo conversacional por WhatsApp
 */
export const propertyIntakeDraftSchema = z.object({
  title: optionalTrimmedString(160),
  code: optionalTrimmedString(40),
  description: optionalTrimmedString(2000),
  propertyType: propertyTypeEnum.optional(),
  operationIntent: z.enum(["rent", "sale", "purchased"]).optional(),
  operationType: propertyOperationEnum.optional(),
  status: propertyStatusEnum.optional(),
  ownerContactId: optionalUuid.optional(),
  assignedAgentId: optionalUuid.optional(),
  addressLine: optionalTrimmedString(200),
  neighborhood: optionalTrimmedString(100),
  city: optionalTrimmedString(100),
  stateProvince: optionalTrimmedString(100),
  country: z.enum(["AR", "US"]).optional(),
  price: z
    .number()
    .min(0, "El precio no puede ser negativo.")
    .nullable()
    .optional(),
  expensesAmount: z
    .number()
    .min(0, "Las expensas no pueden ser negativas.")
    .nullable()
    .optional(),
  currency: z.enum(["USD", "ARS"]).optional(),
  rooms: z.number().int().min(0).max(99).nullable().optional(),
  bedrooms: z.number().int().min(0).max(99).nullable().optional(),
  bathrooms: z.number().int().min(0).max(99).nullable().optional(),
  totalArea: z.number().min(0).nullable().optional(),
  coveredArea: z.number().min(0).nullable().optional(),
  areaUnit: z.enum(["m2", "sqft"]).optional(),
});

export type PropertyIntakeDraftInput = z.input<typeof propertyIntakeDraftSchema>;
export type PropertyIntakeDraft = z.output<typeof propertyIntakeDraftSchema>;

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
 * Pensada para guiar a un agente por WhatsApp o al copiloto Gest AI paso a paso.
 */
export function getMissingPropertyIntakeFields(
  draft: PropertyIntakeDraftInput
): MissingPropertyIntakeField[] {
  const missing: MissingPropertyIntakeField[] = [];

  if (!draft.operationIntent && !draft.operationType) {
    missing.push({
      field: "operation",
      label: "Operación",
      question: "¿Es para alquiler, venta o una propiedad comprada?",
    });
  }

  if (!draft.propertyType) {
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

  if (draft.price === undefined || draft.price === null) {
    missing.push({
      field: "price",
      label: "Precio",
      question: "¿Cuál es el precio publicado y en qué moneda (USD o ARS)?",
    });
  }

  return missing;
}

/**
 * Normaliza un borrador parcial (del asistente de 3 pasos, Gest AI o futuro bot de WhatsApp)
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
    specs.push(`${property.rooms} ${property.rooms === 1 ? "amb" : "amb"}`);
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
