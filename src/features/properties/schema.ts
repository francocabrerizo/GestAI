import { z } from "zod";
import { MAX_MONEY_AMOUNT } from "@/shared/lib/money";

export const propertyTypeEnum = z.enum([
  "apartment",
  "house",
  "ph",
  "commercial",
  "office",
  "land",
  "other",
]);

export const propertyOperationEnum = z.enum(["sale", "rent"]);

export const propertyStatusEnum = z.enum([
  "available",
  "reserved",
  "rented",
  "sold",
  "purchased",
  "maintenance",
  "inactive",
]);

const propertyBaseSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, "Ingresa un título de al menos 3 caracteres.")
    .max(160, "El título es demasiado largo."),
  code: z.string().trim().max(40).optional().or(z.literal("")),
  description: z.string().trim().max(2000).optional().or(z.literal("")),
  propertyType: propertyTypeEnum,
  operationType: propertyOperationEnum,
  status: propertyStatusEnum,
  ownerContactId: z.string().uuid().nullable().optional().or(z.literal("")),
  assignedAgentId: z.string().uuid().nullable().optional().or(z.literal("")),
  addressLine: z.string().trim().max(200).optional().or(z.literal("")),
  neighborhood: z.string().trim().max(100).optional().or(z.literal("")),
  city: z.string().trim().max(100).optional().or(z.literal("")),
  stateProvince: z.string().trim().max(100).optional().or(z.literal("")),
  country: z.enum(["AR", "US"]).default("AR"),
  price: z
    .number()
    .finite("El precio debe ser un número válido.")
    .min(0, "El precio no puede ser negativo.")
    .max(MAX_MONEY_AMOUNT, "El precio supera el límite permitido.")
    .nullable()
    .optional(),
  expensesAmount: z
    .number()
    .finite("Las expensas deben ser un número válido.")
    .min(0, "Las expensas no pueden ser negativas.")
    .max(MAX_MONEY_AMOUNT, "Las expensas superan el límite permitido.")
    .nullable()
    .optional(),
  currency: z.enum(["USD", "ARS"]).default("USD"),
  rooms: z.number().int().min(0).max(99).nullable().optional(),
  bedrooms: z.number().int().min(0).max(99).nullable().optional(),
  bathrooms: z.number().int().min(0).max(99).nullable().optional(),
  totalArea: z.number().finite().min(0).max(99_999_999).nullable().optional(),
  coveredArea: z.number().finite().min(0).max(99_999_999).nullable().optional(),
  areaUnit: z.enum(["m2", "sqft"]).default("m2"),
});

function validateOperationStatusCoherence(
  data: { operationType: "sale" | "rent"; status: string },
  ctx: z.RefinementCtx
) {
  if (data.operationType === "sale" && data.status === "rented") {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["status"],
      message:
        "Una propiedad en operación de venta no puede tener estado 'Alquilada'. Cambia la operación a Alquiler.",
    });
  }
  if (
    data.operationType === "rent" &&
    (data.status === "sold" || data.status === "purchased")
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["status"],
      message:
        "Una propiedad en operación de alquiler no puede tener estado 'Vendida/Comprada'. Cambia la operación a Venta.",
    });
  }
}

export const createPropertySchema = propertyBaseSchema.superRefine(
  validateOperationStatusCoherence
);

export const updatePropertySchema = propertyBaseSchema
  .extend({
    propertyId: z.string().uuid("Identificador de propiedad inválido."),
  })
  .superRefine(validateOperationStatusCoherence);

export const quickUpdatePropertySchema = z
  .object({
    propertyId: z.string().uuid("Identificador de propiedad inválido."),
    status: propertyStatusEnum.optional(),
    assignedAgentId: z
      .string()
      .uuid("Identificador de agente inválido.")
      .nullable()
      .optional(),
  })
  .refine(
    (value) =>
      value.status !== undefined || value.assignedAgentId !== undefined,
    { message: "Indica al menos un cambio para guardar." }
  );

export const propertyIdSchema = z.object({
  propertyId: z.string().uuid("Identificador de propiedad inválido."),
});

export const propertyMediaIdSchema = z.object({
  mediaId: z.string().uuid("Identificador de archivo inválido."),
  propertyId: z.string().uuid("Identificador de propiedad inválido."),
});

export const preparePropertyMediaUploadSchema = z.object({
  propertyId: z.string().uuid("Identificador de propiedad inválido."),
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.enum([
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/avif",
    "application/pdf",
  ]),
  fileSizeBytes: z
    .number()
    .int()
    .positive("El archivo está vacío.")
    .max(15 * 1024 * 1024, "El archivo supera el límite de 15 MB."),
});

export const finalizePropertyMediaUploadSchema = z.object({
  propertyId: z.string().uuid("Identificador de propiedad inválido."),
  storagePath: z.string().trim().min(5).max(500),
  mimeType: z.enum([
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/avif",
    "application/pdf",
  ]),
  fileSizeBytes: z
    .number()
    .int()
    .positive()
    .max(15 * 1024 * 1024, "El archivo supera el límite de 15 MB."),
  isCover: z.boolean().optional(),
});

export type CreatePropertyInput = z.infer<typeof createPropertySchema>;
export type UpdatePropertyInput = z.infer<typeof updatePropertySchema>;
export type QuickUpdatePropertyInput = z.infer<typeof quickUpdatePropertySchema>;
export type PreparePropertyMediaUploadInput = z.infer<
  typeof preparePropertyMediaUploadSchema
>;
export type FinalizePropertyMediaUploadInput = z.infer<
  typeof finalizePropertyMediaUploadSchema
>;
