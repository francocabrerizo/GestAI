import { z } from "zod";

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .email("Ingresa un correo electrónico válido."),
  password: z
    .string()
    .min(6, "La contraseña debe tener al menos 6 caracteres."),
  next: z.string().optional(),
});

export const registerBrokerSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Ingresa tu nombre completo (mínimo 2 caracteres).")
    .max(120, "El nombre es demasiado largo."),
  email: z
    .string()
    .trim()
    .email("Ingresa un correo electrónico válido."),
  password: z
    .string()
    .min(8, "La contraseña debe tener al menos 8 caracteres.")
    .max(128, "La contraseña es demasiado larga."),
  organizationName: z
    .string()
    .trim()
    .min(2, "Ingresa el nombre de tu inmobiliaria.")
    .max(120, "El nombre de la inmobiliaria es demasiado largo."),
  region: z.enum(["AR", "US"], {
    message: "Selecciona un país válido (AR o US).",
  }),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterBrokerInput = z.infer<typeof registerBrokerSchema>;

export interface AuthFormState {
  error?: string;
  fieldErrors?: Record<string, string[] | undefined>;
}
