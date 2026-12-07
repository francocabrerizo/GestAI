"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { recordAuditLog } from "@/shared/audit";
import {
  assertPermission,
  PERMISSIONS,
  type PermissionKey,
} from "@/shared/auth/permissions";
import {
  completeUserPasswordChange,
  createBrokerAuthAccount,
  createTeamMemberAuthAccount,
  deleteBrokerAuthAccount,
  signInWithEmailPassword,
  signOutCurrentUser,
  verifyCurrentPasswordAndChange,
} from "@/shared/auth/provider";
import { getAuthContext } from "@/shared/auth/session";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import type { MemberType, TaskPriority } from "@/shared/db/types";
import {
  deriveDefaultCurrency,
  sanitizeNextPath,
  type MemberDetailData,
  type RoleWithPermissions,
  type TeamMemberItem,
  type TeamMessageItem,
} from "./domain";
import {
  assignTaskToTeamMember,
  createCustomOrganizationRole,
  createTeamChatMessage,
  deleteCustomOrganizationRole,
  getTeamMemberHistoryAndReviews,
  listOrganizationTeamMessages,
  onboardBrokerTenant,
  provisionTeamMemberRecords,
  updateCustomOrganizationRole,
  updateOrganizationMember,
} from "./repository";
import {
  assignMemberTaskSchema,
  changePasswordSchema,
  createRoleSchema,
  createTeamMemberSchema,
  deleteRoleSchema,
  loginSchema,
  registerBrokerSchema,
  sendTeamMessageSchema,
  updateRoleSchema,
  updateTeamMemberSchema,
  type AuthFormState,
} from "./schema";

export interface TeamActionResult<T = void> {
  ok: boolean;
  data?: T;
  error?: string;
}

export async function loginAction(
  _prevState: AuthFormState,
  formData: FormData
): Promise<AuthFormState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    next: formData.get("next") ? String(formData.get("next")) : undefined,
  });

  if (!parsed.success) {
    return {
      fieldErrors: parsed.error.flatten().fieldErrors,
      error: "Revisa los datos ingresados para continuar.",
    };
  }

  const result = await signInWithEmailPassword(
    parsed.data.email,
    parsed.data.password
  );

  if (!result.ok) {
    return {
      error: result.error ?? "No pudimos iniciar sesión.",
    };
  }

  redirect(sanitizeNextPath(parsed.data.next));
}

export async function registerBrokerAction(
  _prevState: AuthFormState,
  formData: FormData
): Promise<AuthFormState> {
  const parsed = registerBrokerSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    password: formData.get("password"),
    organizationName: formData.get("organizationName"),
    region: formData.get("region"),
  });

  if (!parsed.success) {
    return {
      fieldErrors: parsed.error.flatten().fieldErrors,
      error: "Completa correctamente todos los campos del registro.",
    };
  }

  const { fullName, email, password, organizationName, region } = parsed.data;

  const createdAuth = await createBrokerAuthAccount({
    email,
    password,
    fullName,
  });

  if (!createdAuth.ok || !createdAuth.data) {
    return {
      error: createdAuth.error ?? "No pudimos crear tu cuenta de acceso.",
    };
  }

  try {
    await onboardBrokerTenant({
      userId: createdAuth.data.id,
      email: createdAuth.data.email,
      fullName,
      organizationName,
      region,
      currency: deriveDefaultCurrency(region),
    });
  } catch (error) {
    await deleteBrokerAuthAccount(createdAuth.data.id).catch(() => {});
    const message =
      error instanceof Error
        ? error.message
        : "Ocurrió un error al crear tu inmobiliaria.";
    return { error: message };
  }

  const signedIn = await signInWithEmailPassword(email, password);
  if (!signedIn.ok) {
    redirect("/login?registered=1");
  }

  redirect("/");
}

export async function changePasswordAction(
  _prevState: AuthFormState,
  formData: FormData
): Promise<AuthFormState> {
  const ctx = await getAuthContext({ allowPendingPasswordChange: true });
  const isMandatory = ctx.user.mustChangePassword;
  const rawCurrentPassword = formData.get("currentPassword");
  const currentPassword =
    typeof rawCurrentPassword === "string" ? rawCurrentPassword : "";

  const parsed = changePasswordSchema.safeParse({
    currentPassword: currentPassword || undefined,
    newPassword: formData.get("newPassword"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!parsed.success) {
    return {
      fieldErrors: parsed.error.flatten().fieldErrors,
      error: "Revisa la nueva contraseña ingresada.",
    };
  }

  if (!isMandatory) {
    if (currentPassword.trim().length === 0) {
      return {
        fieldErrors: {
          currentPassword: ["Ingresa tu contraseña actual para confirmar el cambio."],
        },
        error: "Ingresa tu contraseña actual para continuar.",
      };
    }
    if (currentPassword === parsed.data.newPassword) {
      return {
        fieldErrors: {
          newPassword: ["La nueva contraseña debe ser distinta a la actual."],
        },
        error: "Elige una contraseña distinta a la actual.",
      };
    }
  }

  const updated = isMandatory
    ? await completeUserPasswordChange(parsed.data.newPassword)
    : await verifyCurrentPasswordAndChange({
        currentPassword,
        newPassword: parsed.data.newPassword,
      });

  if (!updated.ok) {
    return {
      error: updated.error ?? "No pudimos actualizar tu contraseña.",
    };
  }

  await recordAuditLog({
    organizationId: ctx.organization.id,
    actorType: "user",
    actorId: ctx.user.id,
    action: "user.password_changed",
    entityType: "user",
    entityId: ctx.user.id,
    metadata: {
      first_login_rotation: isMandatory,
    },
  });

  revalidatePath("/", "layout");

  if (isMandatory) {
    redirect("/");
  }

  return {
    success: "Tu contraseña se actualizó correctamente.",
  };
}

export async function logoutAction(): Promise<void> {
  await signOutCurrentUser();
  redirect("/login");
}

// ============================================================================
// SERVER ACTIONS DE MI EQUIPO (RBAC ESTRICTO EN SERVIDOR)
// ============================================================================

export async function createRoleAction(input: {
  name: string;
  description?: string;
  permissions: PermissionKey[];
}): Promise<TeamActionResult<RoleWithPermissions>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.TEAM_MANAGE);

  const parsed = createRoleSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revisa los datos del rol.",
    };
  }

  try {
    const role = await createCustomOrganizationRole({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      name: parsed.data.name,
      description: parsed.data.description,
      permissions: parsed.data.permissions as PermissionKey[],
    });

    revalidatePath("/team");
    return { ok: true, data: role };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "No se pudo crear el rol.",
    };
  }
}

export async function updateRoleAction(input: {
  roleId: string;
  name: string;
  description?: string;
  permissions: PermissionKey[];
}): Promise<TeamActionResult<RoleWithPermissions>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.TEAM_MANAGE);

  const parsed = updateRoleSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revisa los datos del rol.",
    };
  }

  try {
    const role = await updateCustomOrganizationRole({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      roleId: parsed.data.roleId,
      name: parsed.data.name,
      description: parsed.data.description,
      permissions: parsed.data.permissions as PermissionKey[],
    });

    revalidatePath("/team");
    revalidatePath("/", "layout");
    return { ok: true, data: role };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "No se pudo actualizar el rol.",
    };
  }
}

export async function deleteRoleAction(
  input: string | { roleId: string; reassignToRoleId?: string }
): Promise<TeamActionResult<{ reassignedCount: number }>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.TEAM_MANAGE);

  const normalized = typeof input === "string" ? { roleId: input } : input;
  const parsed = deleteRoleSchema.safeParse(normalized);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Identificador de rol inválido.",
    };
  }

  try {
    const result = await deleteCustomOrganizationRole({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorIsOwner: ctx.role.isSystemOwner,
      roleId: parsed.data.roleId,
      reassignToRoleId: parsed.data.reassignToRoleId,
    });

    revalidatePath("/team");
    revalidatePath("/", "layout");
    return { ok: true, data: result };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "No se pudo eliminar el rol.",
    };
  }
}

export async function createTeamMemberAction(input: {
  fullName: string;
  email: string;
  phone?: string;
  roleId: string;
  memberType: MemberType;
  specialty?: string;
}): Promise<
  TeamActionResult<{
    member: TeamMemberItem;
    oneTimeCredentials: { email: string; temporaryPassword: string };
  }>
> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.TEAM_MANAGE);

  const parsed = createTeamMemberSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Revisa los datos del nuevo miembro.",
    };
  }

  // Verificar existencia del rol y guardia anti-escalada antes de tocar Auth
  const supabase = await createServerSupabaseClient();
  const { data: targetRole } = await supabase
    .from("roles")
    .select("id, is_system_owner")
    .eq("id", parsed.data.roleId)
    .eq("organization_id", ctx.organization.id)
    .maybeSingle();

  if (!targetRole) {
    return {
      ok: false,
      error: "El rol seleccionado no pertenece a tu organización.",
    };
  }

  if (targetRole.is_system_owner && !ctx.role.isSystemOwner) {
    return {
      ok: false,
      error:
        "Solo el propietario de la organización puede asignar un rol propietario.",
    };
  }

  // Crear usuario en Auth con contraseña temporal segura (crypto.randomBytes + email_confirm: true)
  const createdAuth = await createTeamMemberAuthAccount({
    email: parsed.data.email,
    fullName: parsed.data.fullName,
  });

  if (!createdAuth.ok || !createdAuth.data) {
    return {
      ok: false,
      error: createdAuth.error ?? "No se pudo crear la cuenta del miembro.",
    };
  }

  try {
    const member = await provisionTeamMemberRecords({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      newUserId: createdAuth.data.id,
      fullName: parsed.data.fullName,
      email: createdAuth.data.email,
      phone: parsed.data.phone,
      roleId: parsed.data.roleId,
      memberType: parsed.data.memberType,
      specialty: parsed.data.specialty,
    });

    revalidatePath("/team");

    return {
      ok: true,
      data: {
        member,
        oneTimeCredentials: {
          email: createdAuth.data.email,
          temporaryPassword: createdAuth.data.temporaryPassword,
        },
      },
    };
  } catch (error) {
    await deleteBrokerAuthAccount(createdAuth.data.id).catch(() => {});
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo registrar al miembro en el equipo.",
    };
  }
}

export async function updateTeamMemberAction(input: {
  memberId: string;
  roleId: string;
  memberType: MemberType;
  specialty?: string;
  isActive: boolean;
}): Promise<TeamActionResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.TEAM_MANAGE);

  const parsed = updateTeamMemberSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Revisa los datos de actualización.",
    };
  }

  try {
    await updateOrganizationMember({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorIsOwner: ctx.role.isSystemOwner,
      memberId: parsed.data.memberId,
      roleId: parsed.data.roleId,
      memberType: parsed.data.memberType,
      specialty: parsed.data.specialty,
      isActive: parsed.data.isActive,
    });

    revalidatePath("/team");
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo actualizar el miembro.",
    };
  }
}

export async function assignMemberTaskAction(input: {
  memberUserId: string;
  title: string;
  description?: string;
  priority: TaskPriority;
}): Promise<TeamActionResult<{ id: string }>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.TEAM_MANAGE);

  const parsed = assignMemberTaskSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revisa los datos de la tarea.",
    };
  }

  try {
    const created = await assignTaskToTeamMember({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      memberUserId: parsed.data.memberUserId,
      title: parsed.data.title,
      description: parsed.data.description,
      priority: parsed.data.priority,
    });

    revalidatePath("/team");
    revalidatePath("/");
    return { ok: true, data: created };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "No se pudo asignar la tarea.",
    };
  }
}

export async function getMemberDetailAction(
  memberId: string
): Promise<TeamActionResult<MemberDetailData>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.TEAM_MANAGE);

  const parsed = deleteRoleSchema.safeParse({ roleId: memberId });
  if (!parsed.success) {
    return { ok: false, error: "Identificador de miembro inválido." };
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data: memberRow, error: memberError } = await supabase
      .from("organization_members")
      .select("id, user_id")
      .eq("id", memberId)
      .eq("organization_id", ctx.organization.id)
      .maybeSingle();

    if (memberError || !memberRow) {
      return { ok: false, error: "No encontramos al miembro en tu organización." };
    }

    const detail = await getTeamMemberHistoryAndReviews({
      organizationId: ctx.organization.id,
      memberId: memberRow.id,
      memberUserId: memberRow.user_id,
    });

    return { ok: true, data: detail };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo cargar el detalle del miembro.",
    };
  }
}

export async function refreshTeamMessagesAction(): Promise<
  TeamActionResult<TeamMessageItem[]>
> {
  // Cualquier miembro activo de la organización puede leer el chat interno (RLS filtra directos)
  const ctx = await getAuthContext();
  try {
    const messages = await listOrganizationTeamMessages(
      ctx.organization.id,
      100
    );
    return { ok: true, data: messages };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudieron actualizar los mensajes.",
    };
  }
}

export async function sendTeamMessageAction(input: {
  channelScope: "general" | "direct";
  recipientUserId?: string | null;
  body: string;
}): Promise<TeamActionResult<TeamMessageItem>> {
  // Chat interno habilitado para cualquier miembro activo (desacoplado de `team:manage`).
  // El aislamiento de tenant y emisor está garantizado por `getAuthContext()` + RLS en `team_messages`.
  const ctx = await getAuthContext();

  const parsed = sendTeamMessageSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Mensaje inválido.",
    };
  }

  try {
    const message = await createTeamChatMessage({
      organizationId: ctx.organization.id,
      senderUserId: ctx.user.id,
      senderName: ctx.user.fullName,
      channelScope: parsed.data.channelScope,
      recipientUserId: parsed.data.recipientUserId,
      body: parsed.data.body,
    });

    revalidatePath("/team");
    return { ok: true, data: message };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "No se pudo enviar el mensaje.",
    };
  }
}
