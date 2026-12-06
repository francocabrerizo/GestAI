import { z } from "zod";
import type { ContactRole, Currency } from "@/shared/db/types";
import { parseLocalizedMoneyInput } from "@/shared/lib/money";
import {
  contactCategoryTagEnum,
  contactRoleEnum,
  contactSourceChannelEnum,
  contactStatusEnum,
  createContactSchema,
  type CreateContactInput,
} from "./schema";

export interface ContactIntakeOrgDefaults {
  currency: Currency;
  assignedTo?: string | null;
}

export interface MissingContactIntakeField {
  field: "fullName" | "contact" | "contactRoles" | "interest";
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
 * Extrae el identificador numérico limpio para WhatsApp a partir de un teléfono humano
 * (ej. "+54 9 11 5555-1234" -> "5491155551234").
 */
export function normalizePhoneToWhatsappId(
  phone: string | null | undefined
): string | undefined {
  if (!phone) return undefined;
  const digits = phone.replace(/[^\d]/g, "");
  if (digits.length < 7) return undefined;
  return digits.slice(0, 20);
}

/**
 * Limpia y deduplica etiquetas provenientes de chips UI, texto separado por comas
 * o listas generadas por IA/WhatsApp.
 */
export function cleanContactTags(
  raw: string | string[] | null | undefined
): string[] {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : raw.split(",");
  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const entry of list) {
    const normalized = entry
      .trim()
      .replace(/^#+/, "")
      .replace(/\s+/g, " ")
      .slice(0, 32);
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(normalized);
  }

  return cleaned;
}

/**
 * Normaliza un usuario de Instagram quitando URLs o @ duplicados.
 */
export function normalizeInstagramHandle(
  raw: string | null | undefined
): string | undefined {
  if (!raw) return undefined;
  let cleaned = raw.trim();
  if (!cleaned) return undefined;
  cleaned = cleaned
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
    .replace(/\/.*$/, "")
    .replace(/^@+/, "")
    .trim();
  if (!cleaned) return undefined;
  return `@${cleaned}`.slice(0, 60);
}

/**
 * Borrador parcial y tolerante para el alta guiada de contactos.
 * Comparte contrato con:
 * - Asistente de 3 pasos en `/contacts`
 * - Propuestas de Gest AI (`ai_action_proposals` -> `create_contact`)
 * - Futuro flujo conversacional vía Bot de WhatsApp
 */
const localizedOptionalBudget = z
  .union([z.number(), z.string()])
  .nullable()
  .optional()
  .transform((val, ctx) => {
    if (val === undefined || val === null) return null;
    if (typeof val === "string" && val.trim() === "") return null;
    const parsed = parseLocalizedMoneyInput(val);
    if (parsed === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "El presupuesto debe ser un número válido mayor o igual a 0.",
      });
      return z.NEVER;
    }
    return parsed;
  });

export const contactIntakeDraftSchema = z.object({
  fullName: optionalTrimmedString(120),
  email: optionalTrimmedString(160),
  phone: optionalTrimmedString(40),
  whatsappId: optionalTrimmedString(60),
  instagramHandle: optionalTrimmedString(60),
  nationalId: optionalTrimmedString(40),
  birthDate: optionalTrimmedString(20),
  contactRoles: z.array(contactRoleEnum).optional(),
  categoryTag: contactCategoryTagEnum.optional(),
  status: contactStatusEnum.optional(),
  sourceChannel: contactSourceChannelEnum.optional(),
  assignedTo: optionalUuid.optional(),
  budgetMin: localizedOptionalBudget,
  budgetMax: localizedOptionalBudget,
  currency: z.enum(["USD", "ARS"]).optional(),
  tags: z.union([z.array(z.string()), z.string()]).nullable().optional(),
  notes: optionalTrimmedString(2000),
});

export type ContactIntakeDraftInput = z.input<typeof contactIntakeDraftSchema>;
export type ContactIntakeDraft = z.output<typeof contactIntakeDraftSchema>;

/**
 * Detecta en orden conversacional qué datos faltan para completar un contacto.
 * Pensada para que un bot de WhatsApp o el chat de Gest AI pida los datos paso a paso.
 */
export function getMissingContactIntakeFields(
  draft: ContactIntakeDraftInput
): MissingContactIntakeField[] {
  const missing: MissingContactIntakeField[] = [];

  if (!draft.fullName || draft.fullName.trim().length < 2) {
    missing.push({
      field: "fullName",
      label: "Nombre completo",
      question: "¿Cuál es el nombre completo de la persona?",
    });
  }

  const hasPhone = Boolean(draft.phone?.trim());
  const hasEmail = Boolean(draft.email?.trim());
  if (!hasPhone && !hasEmail) {
    missing.push({
      field: "contact",
      label: "Teléfono o correo",
      question:
        "¿Cuál es su teléfono / WhatsApp o correo electrónico para contactarlo?",
    });
  }

  const roles = draft.contactRoles ?? [];
  if (roles.length === 0) {
    missing.push({
      field: "contactRoles",
      label: "Rol",
      question:
        "¿Qué rol cumple? (lead, propietario, inquilino, comprador o proveedor)",
    });
  } else {
    const isDemandRole = roles.includes("lead") || roles.includes("buyer");
    const hasOperation = Boolean(draft.categoryTag && draft.categoryTag !== "none");
    const hasBudget = draft.budgetMin != null || draft.budgetMax != null;

    if (isDemandRole && !hasOperation && !hasBudget) {
      missing.push({
        field: "interest",
        label: "Operación o presupuesto",
        question:
          "¿Está buscando alquilar o comprar, y con qué presupuesto aproximado?",
      });
    }
  }

  return missing;
}

/**
 * Normaliza un borrador parcial (del asistente de 3 pasos, Gest AI o futuro bot de WhatsApp)
 * heredando moneda por defecto de la organización, derivando `whatsappId` desde el teléfono
 * y limpiando etiquetas/redes para entregar un payload validado contra `createContactSchema`.
 */
export function normalizeContactIntakeToPayload(
  rawDraft: ContactIntakeDraftInput,
  orgDefaults: ContactIntakeOrgDefaults
): CreateContactInput {
  const draft = contactIntakeDraftSchema.parse(rawDraft);

  const currency: Currency = draft.currency ?? orgDefaults.currency;
  const roles: ContactRole[] =
    draft.contactRoles && draft.contactRoles.length > 0
      ? Array.from(new Set(draft.contactRoles))
      : ["lead"];

  const normalizedWhatsappId =
    draft.whatsappId ?? normalizePhoneToWhatsappId(draft.phone);

  const normalizedInstagram = normalizeInstagramHandle(draft.instagramHandle);
  const cleanedTags = cleanContactTags(draft.tags);

  const assignedTo =
    draft.assignedTo !== undefined
      ? draft.assignedTo
      : (orgDefaults.assignedTo ?? null);

  return createContactSchema.parse({
    fullName: draft.fullName ?? "",
    email: draft.email ?? "",
    phone: draft.phone ?? "",
    whatsappId: normalizedWhatsappId ?? "",
    instagramHandle: normalizedInstagram ?? "",
    nationalId: draft.nationalId ?? "",
    birthDate: draft.birthDate ?? "",
    contactRoles: roles,
    categoryTag: draft.categoryTag ?? "none",
    status: draft.status ?? "active",
    sourceChannel: draft.sourceChannel ?? "manual",
    assignedTo,
    budgetMin: draft.budgetMin ?? null,
    budgetMax: draft.budgetMax ?? null,
    currency,
    tags: cleanedTags,
    notes: draft.notes ?? "",
  });
}
