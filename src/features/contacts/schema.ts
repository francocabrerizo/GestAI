import { z } from "zod";
import { isValidIsoCalendarDate } from "@/shared/db/tenant-guards";
import { parseLocalizedMoneyInput } from "@/shared/lib/money";

const localizedBudgetField = z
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
        message: "Ingresa un presupuesto válido mayor o igual a 0.",
      });
      return z.NEVER;
    }
    return parsed;
  });

export const contactRoleEnum = z.enum([
  "lead",
  "tenant",
  "owner",
  "buyer",
  "provider",
  "other",
]);

export const contactCategoryTagEnum = z.enum([
  "none",
  "purchased",
  "for_sale",
  "rented",
  "for_rent",
]);

export const contactStatusEnum = z.enum(["active", "inactive", "archived"]);

export const contactSourceChannelEnum = z.enum([
  "whatsapp",
  "instagram",
  "messenger",
  "manual",
  "portal",
  "referral",
  "telegram",
  "sms",
]);

const contactBaseSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Ingresa el nombre completo del contacto.")
      .max(120, "El nombre es demasiado largo."),
    email: z
      .string()
      .trim()
      .email("Ingresa un correo electrónico válido.")
      .optional()
      .or(z.literal("")),
    phone: z.string().trim().max(40).optional().or(z.literal("")),
    whatsappId: z.string().trim().max(60).optional().or(z.literal("")),
    instagramHandle: z.string().trim().max(60).optional().or(z.literal("")),
    nationalId: z.string().trim().max(40).optional().or(z.literal("")),
    birthDate: z
      .string()
      .trim()
      .refine(
        (val) => val === "" || isValidIsoCalendarDate(val),
        "Fecha inválida (AAAA-MM-DD)."
      )
      .optional()
      .or(z.literal("")),
    contactRoles: z
      .array(contactRoleEnum)
      .min(1, "Selecciona al menos un rol para el contacto."),
    categoryTag: contactCategoryTagEnum.default("none"),
    status: contactStatusEnum.default("active"),
    sourceChannel: contactSourceChannelEnum.default("manual"),
    assignedTo: z.string().uuid().nullable().optional().or(z.literal("")),
    budgetMin: localizedBudgetField,
    budgetMax: localizedBudgetField,
    currency: z.enum(["USD", "ARS"]).default("USD"),
    tags: z.array(z.string().trim().min(1).max(32)).default([]),
    notes: z.string().trim().max(2000).optional().or(z.literal("")),
  })
  .refine(
    (data) =>
      data.budgetMin == null ||
      data.budgetMax == null ||
      data.budgetMax >= data.budgetMin,
    {
      message: "El presupuesto máximo no puede ser menor al mínimo.",
      path: ["budgetMax"],
    }
  );

export const createContactSchema = contactBaseSchema;

export const updateContactSchema = contactBaseSchema.safeExtend({
  contactId: z.string().uuid("Identificador de contacto inválido."),
});

export const quickUpdateContactSchema = z
  .object({
    contactId: z.string().uuid("Identificador de contacto inválido."),
    status: contactStatusEnum.optional(),
    assignedTo: z
      .string()
      .uuid("Identificador de responsable inválido.")
      .nullable()
      .optional(),
  })
  .refine(
    (value) => value.status !== undefined || value.assignedTo !== undefined,
    { message: "Indica al menos un cambio para guardar." }
  );

export const contactIdSchema = z.object({
  contactId: z.string().uuid("Identificador de contacto inválido."),
});

export type CreateContactInput = z.infer<typeof createContactSchema>;
export type UpdateContactInput = z.infer<typeof updateContactSchema>;
export type QuickUpdateContactInput = z.infer<typeof quickUpdateContactSchema>;
