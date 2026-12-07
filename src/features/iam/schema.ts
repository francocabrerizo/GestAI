import { z } from "zod";
import { ALL_PERMISSIONS } from "@/shared/auth/permissions";

const permissionKeySchema = z.enum(
  ALL_PERMISSIONS as [string, ...string[]]
);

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

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().optional(),
    newPassword: z
      .string()
      .min(8, "La nueva contraseña debe tener al menos 8 caracteres.")
      .max(128, "La contraseña es demasiado larga."),
    confirmPassword: z
      .string()
      .min(8, "Confirma tu nueva contraseña."),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Las contraseñas no coinciden.",
    path: ["confirmPassword"],
  });

export const createRoleSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "El nombre del rol debe tener al menos 2 caracteres.")
    .max(60, "El nombre del rol es demasiado largo."),
  description: z
    .string()
    .trim()
    .max(220, "La descripción es demasiado larga.")
    .optional()
    .or(z.literal("")),
  permissions: z
    .array(permissionKeySchema)
    .min(1, "Selecciona al menos un permiso para el rol."),
});

export const updateRoleSchema = z.object({
  roleId: z.string().uuid("Identificador de rol inválido."),
  name: z
    .string()
    .trim()
    .min(2, "El nombre del rol debe tener al menos 2 caracteres.")
    .max(60, "El nombre del rol es demasiado largo."),
  description: z
    .string()
    .trim()
    .max(220, "La descripción es demasiado larga.")
    .optional()
    .or(z.literal("")),
  permissions: z
    .array(permissionKeySchema)
    .min(1, "Selecciona al menos un permiso para el rol."),
});

export const deleteRoleSchema = z
  .object({
    roleId: z.string().uuid("Identificador de rol inválido."),
    reassignToRoleId: z
      .string()
      .uuid("Selecciona un rol destino válido.")
      .optional(),
  })
  .refine(
    (data) => !data.reassignToRoleId || data.reassignToRoleId !== data.roleId,
    {
      message: "El rol destino debe ser distinto al rol que deseas eliminar.",
      path: ["reassignToRoleId"],
    }
  );

export const createTeamMemberSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Ingresa el nombre completo del miembro.")
    .max(120, "El nombre es demasiado largo."),
  email: z
    .string()
    .trim()
    .email("Ingresa un correo electrónico válido."),
  phone: z
    .string()
    .trim()
    .max(40, "El teléfono es demasiado largo.")
    .optional()
    .or(z.literal("")),
  roleId: z.string().uuid("Selecciona un rol válido."),
  memberType: z.enum([
    "broker",
    "admin",
    "sales",
    "maintenance",
    "marketing",
    "other",
  ]),
  specialty: z
    .string()
    .trim()
    .max(100, "La especialidad es demasiado larga.")
    .optional()
    .or(z.literal("")),
});

export const updateTeamMemberSchema = z.object({
  memberId: z.string().uuid("Identificador de miembro inválido."),
  roleId: z.string().uuid("Selecciona un rol válido."),
  memberType: z.enum([
    "broker",
    "admin",
    "sales",
    "maintenance",
    "marketing",
    "other",
  ]),
  specialty: z
    .string()
    .trim()
    .max(100, "La especialidad es demasiado larga.")
    .optional()
    .or(z.literal("")),
  isActive: z.boolean(),
});

export const assignMemberTaskSchema = z.object({
  memberUserId: z.string().uuid("Miembro destino inválido."),
  title: z
    .string()
    .trim()
    .min(2, "Escribe un título de al menos 2 caracteres.")
    .max(160, "El título es demasiado largo."),
  description: z
    .string()
    .trim()
    .max(500, "La descripción no puede superar los 500 caracteres.")
    .optional()
    .or(z.literal("")),
  priority: z.enum(["urgent", "high", "medium", "low"]).default("medium"),
});

export const sendTeamMessageSchema = z
  .object({
    channelScope: z.enum(["general", "direct"]),
    recipientUserId: z.string().uuid().nullable().optional(),
    body: z
      .string()
      .trim()
      .min(1, "Escribe un mensaje antes de enviar.")
      .max(2000, "El mensaje no puede superar los 2000 caracteres."),
  })
  .refine(
    (data) =>
      data.channelScope === "general" || Boolean(data.recipientUserId),
    {
      message: "Selecciona un compañero para enviar un mensaje directo.",
      path: ["recipientUserId"],
    }
  );

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterBrokerInput = z.infer<typeof registerBrokerSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type CreateRoleInput = z.infer<typeof createRoleSchema>;
export type UpdateRoleInput = z.infer<typeof updateRoleSchema>;
export type CreateTeamMemberInput = z.infer<typeof createTeamMemberSchema>;
export type UpdateTeamMemberInput = z.infer<typeof updateTeamMemberSchema>;
export type AssignMemberTaskInput = z.infer<typeof assignMemberTaskSchema>;
export type SendTeamMessageInput = z.infer<typeof sendTeamMessageSchema>;

export interface AuthFormState {
  error?: string;
  success?: string;
  fieldErrors?: Record<string, string[] | undefined>;
}
