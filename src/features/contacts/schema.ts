import { z } from "zod";

const contactRoleEnum = z.enum([
  "lead",
  "tenant",
  "owner",
  "buyer",
  "provider",
  "other",
]);

const contactBaseSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Ingresa el nombre completo del contacto.")
      .max(120, "El nombre es demasiado largo."),
    email: z.string().trim().email("Correo inválido.").optional().or(z.literal("")),
    phone: z.string().trim().max(40).optional().or(z.literal("")),
    whatsappId: z.string().trim().max(60).optional().or(z.literal("")),
    instagramHandle: z.string().trim().max(60).optional().or(z.literal("")),
    nationalId: z.string().trim().max(40).optional().or(z.literal("")),
    birthDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida (YYYY-MM-DD).")
      .optional()
      .or(z.literal("")),
    contactRoles: z
      .array(contactRoleEnum)
      .min(1, "Selecciona al menos un rol para el contacto."),
    categoryTag: z
      .enum(["none", "purchased", "for_sale", "rented", "for_rent"])
      .default("none"),
    status: z.enum(["active", "inactive", "archived"]).default("active"),
    sourceChannel: z
      .enum([
        "whatsapp",
        "instagram",
        "messenger",
        "manual",
        "portal",
        "referral",
        "telegram",
        "sms",
      ])
      .default("manual"),
    assignedTo: z.string().uuid().nullable().optional().or(z.literal("")),
    budgetMin: z.number().min(0).nullable().optional(),
    budgetMax: z.number().min(0).nullable().optional(),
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

export const contactIdSchema = z.object({
  contactId: z.string().uuid("Identificador de contacto inválido."),
});

export type CreateContactInput = z.infer<typeof createContactSchema>;
export type UpdateContactInput = z.infer<typeof updateContactSchema>;
