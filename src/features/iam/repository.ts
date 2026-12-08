import { recordAuditLog } from "@/shared/audit";
import {
  ALL_PERMISSIONS,
  isPermissionKey,
  type PermissionKey,
} from "@/shared/auth/permissions";
import { createAdminSupabaseClient } from "@/shared/db/supabase-admin";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import type { Currency, MemberType, Region, TaskPriority } from "@/shared/db/types";
import { resolveOrganizationTimezone } from "@/shared/lib/dates";
import {
  buildUniqueOrganizationSlug,
  normalizeMemberType,
  OWNER_ROLE_DESCRIPTION,
  OWNER_ROLE_NAME,
  type MemberDetailData,
  type RoleWithPermissions,
  type TeamMemberItem,
  type TeamMessageItem,
} from "./domain";

export interface OnboardBrokerTenantInput {
  userId: string;
  email: string;
  fullName: string;
  organizationName: string;
  region: Region;
  currency: Currency;
}

export interface OnboardBrokerTenantResult {
  organizationId: string;
  roleId: string;
  memberId: string;
}

/**
 * Ejecuta el onboarding inicial de un broker en una secuencia con limpieza
 * automática (rollback compensatorio) si cualquier paso falla.
 * Usa service_role únicamente en servidor para crear el tenant inicial antes
 * de que existan políticas de membresía para el nuevo usuario.
 */
export async function onboardBrokerTenant(
  input: OnboardBrokerTenantInput
): Promise<OnboardBrokerTenantResult> {
  const admin = createAdminSupabaseClient();
  let createdUser = false;
  let createdOrgId: string | null = null;

  try {
    // 1. Crear perfil de negocio en public.users (desacoplado de auth.users)
    const { error: userError } = await admin.from("users").insert({
      id: input.userId,
      email: input.email.trim().toLowerCase(),
      full_name: input.fullName.trim(),
      must_change_password: false,
    });

    if (userError) {
      throw new Error(`Error al crear el perfil de usuario: ${userError.message}`);
    }
    createdUser = true;

    // 2. Crear organización (tenant)
    const slug = buildUniqueOrganizationSlug(input.organizationName);
    const { data: organization, error: orgError } = await admin
      .from("organizations")
      .insert({
        name: input.organizationName.trim(),
        slug,
        default_region: input.region,
        default_currency: input.currency,
        timezone: resolveOrganizationTimezone(null, input.region),
      })
      .select("id")
      .single();

    if (orgError || !organization) {
      throw new Error(
        `Error al crear la organización: ${orgError?.message ?? "sin datos"}`
      );
    }
    createdOrgId = organization.id;

    // 3. Crear rol propietario del sistema
    const { data: ownerRole, error: roleError } = await admin
      .from("roles")
      .insert({
        organization_id: organization.id,
        name: OWNER_ROLE_NAME,
        description: OWNER_ROLE_DESCRIPTION,
        is_system_owner: true,
      })
      .select("id")
      .single();

    if (roleError || !ownerRole) {
      throw new Error(
        `Error al crear el rol propietario: ${roleError?.message ?? "sin datos"}`
      );
    }

    // 4. Sembrar catálogo completo de permisos granulares al rol propietario
    const permissionRows = ALL_PERMISSIONS.map((permissionKey) => ({
      organization_id: organization.id,
      role_id: ownerRole.id,
      permission_key: permissionKey,
    }));

    const { error: permsError } = await admin
      .from("role_permissions")
      .insert(permissionRows);

    if (permsError) {
      throw new Error(
        `Error al asignar permisos del propietario: ${permsError.message}`
      );
    }

    // 5. Asociar al broker como miembro activo de la organización
    const { data: member, error: memberError } = await admin
      .from("organization_members")
      .insert({
        organization_id: organization.id,
        user_id: input.userId,
        role_id: ownerRole.id,
        member_type: "broker",
        is_active: true,
      })
      .select("id")
      .single();

    if (memberError || !member) {
      throw new Error(
        `Error al vincular al broker con su inmobiliaria: ${
          memberError?.message ?? "sin datos"
        }`
      );
    }

    // 6. Registrar evento inicial en audit_logs
    await recordAuditLog(
      {
        organizationId: organization.id,
        actorType: "user",
        actorId: input.userId,
        action: "organization.onboarded",
        entityType: "organization",
        entityId: organization.id,
        metadata: {
          organization_name: input.organizationName.trim(),
          slug,
          default_region: input.region,
          default_currency: input.currency,
          owner_role_id: ownerRole.id,
        },
      },
      admin
    );

    return {
      organizationId: organization.id,
      roleId: ownerRole.id,
      memberId: member.id,
    };
  } catch (error) {
    if (createdOrgId) {
      await admin.from("organizations").delete().eq("id", createdOrgId);
    }
    if (createdUser) {
      await admin.from("users").delete().eq("id", input.userId);
    }
    throw error;
  }
}

// ============================================================================
// MI EQUIPO — ROLES DINÁMICOS, MIEMBROS, TAREAS, HISTORIAL Y CHAT INTERNO
// ============================================================================

export async function listOrganizationRolesWithPermissions(
  organizationId: string
): Promise<RoleWithPermissions[]> {
  const supabase = await createServerSupabaseClient();

  const [rolesRes, permsRes, membersRes] = await Promise.all([
    supabase
      .from("roles")
      .select("id, organization_id, name, description, is_system_owner, created_at")
      .eq("organization_id", organizationId)
      .order("is_system_owner", { ascending: false })
      .order("name", { ascending: true }),
    supabase
      .from("role_permissions")
      .select("role_id, permission_key")
      .eq("organization_id", organizationId),
    supabase
      .from("organization_members")
      .select("role_id")
      .eq("organization_id", organizationId),
  ]);

  if (rolesRes.error) {
    throw new Error(`No se pudieron cargar los roles: ${rolesRes.error.message}`);
  }

  const permsByRole = new Map<string, PermissionKey[]>();
  for (const row of permsRes.data ?? []) {
    if (!isPermissionKey(row.permission_key)) continue;
    const list = permsByRole.get(row.role_id) ?? [];
    list.push(row.permission_key);
    permsByRole.set(row.role_id, list);
  }

  const countByRole = new Map<string, number>();
  for (const row of membersRes.data ?? []) {
    countByRole.set(row.role_id, (countByRole.get(row.role_id) ?? 0) + 1);
  }

  return (rolesRes.data ?? []).map((role) => ({
    id: role.id,
    organizationId: role.organization_id,
    name: role.name,
    description: role.description,
    isSystemOwner: role.is_system_owner,
    permissions: role.is_system_owner
      ? [...ALL_PERMISSIONS]
      : (permsByRole.get(role.id) ?? []),
    memberCount: countByRole.get(role.id) ?? 0,
    createdAt: role.created_at,
  }));
}

export async function createCustomOrganizationRole(params: {
  organizationId: string;
  actorUserId: string;
  name: string;
  description?: string;
  permissions: PermissionKey[];
}): Promise<RoleWithPermissions> {
  const supabase = await createServerSupabaseClient();

  const { data: role, error: roleError } = await supabase
    .from("roles")
    .insert({
      organization_id: params.organizationId,
      name: params.name.trim(),
      description: params.description?.trim() || null,
      is_system_owner: false,
    })
    .select("id, organization_id, name, description, is_system_owner, created_at")
    .single();

  if (roleError || !role) {
    if (roleError?.code === "23505") {
      throw new Error("Ya existe un rol con ese nombre en tu organización.");
    }
    throw new Error(
      `No se pudo crear el rol: ${roleError?.message ?? "sin respuesta"}`
    );
  }

  const uniquePermissions = Array.from(new Set(params.permissions));
  const { error: permsError } = await supabase.from("role_permissions").insert(
    uniquePermissions.map((permissionKey) => ({
      organization_id: params.organizationId,
      role_id: role.id,
      permission_key: permissionKey,
    }))
  );

  if (permsError) {
    await supabase
      .from("roles")
      .delete()
      .eq("id", role.id)
      .eq("organization_id", params.organizationId);
    throw new Error(`No se pudieron asignar los permisos: ${permsError.message}`);
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "role.created",
      entityType: "role",
      entityId: role.id,
      metadata: {
        name: role.name,
        permissions: uniquePermissions,
      },
    },
    supabase
  );

  return {
    id: role.id,
    organizationId: role.organization_id,
    name: role.name,
    description: role.description,
    isSystemOwner: role.is_system_owner,
    permissions: uniquePermissions,
    memberCount: 0,
    createdAt: role.created_at,
  };
}

export async function updateCustomOrganizationRole(params: {
  organizationId: string;
  actorUserId: string;
  roleId: string;
  name: string;
  description?: string;
  permissions: PermissionKey[];
}): Promise<RoleWithPermissions> {
  const supabase = await createServerSupabaseClient();

  const { data: existing, error: lookupError } = await supabase
    .from("roles")
    .select("id, is_system_owner")
    .eq("id", params.roleId)
    .eq("organization_id", params.organizationId)
    .maybeSingle();

  if (lookupError || !existing) {
    throw new Error("No encontramos el rol indicado en tu organización.");
  }

  if (existing.is_system_owner) {
    throw new Error(
      "El rol propietario del sistema está protegido y no puede modificarse."
    );
  }

  const { data: updated, error: updateError } = await supabase
    .from("roles")
    .update({
      name: params.name.trim(),
      description: params.description?.trim() || null,
    })
    .eq("id", params.roleId)
    .eq("organization_id", params.organizationId)
    .eq("is_system_owner", false)
    .select("id, organization_id, name, description, is_system_owner, created_at")
    .single();

  if (updateError || !updated) {
    if (updateError?.code === "23505") {
      throw new Error("Ya existe otro rol con ese nombre en tu organización.");
    }
    throw new Error(
      `No se pudo actualizar el rol: ${updateError?.message ?? "sin respuesta"}`
    );
  }

  const uniquePermissions = Array.from(new Set(params.permissions));

  const { error: deletePermsError } = await supabase
    .from("role_permissions")
    .delete()
    .eq("role_id", params.roleId)
    .eq("organization_id", params.organizationId);

  if (deletePermsError) {
    throw new Error(
      `No se pudieron actualizar los permisos del rol: ${deletePermsError.message}`
    );
  }

  const { error: insertPermsError } = await supabase
    .from("role_permissions")
    .insert(
      uniquePermissions.map((permissionKey) => ({
        organization_id: params.organizationId,
        role_id: params.roleId,
        permission_key: permissionKey,
      }))
    );

  if (insertPermsError) {
    throw new Error(
      `No se pudieron guardar los nuevos permisos: ${insertPermsError.message}`
    );
  }

  const { count, error: countError } = await supabase
    .from("organization_members")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", params.organizationId)
    .eq("role_id", params.roleId);

  if (countError) {
    throw new Error(
      `No se pudo verificar si el rol tiene miembros asignados: ${countError.message}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "role.updated",
      entityType: "role",
      entityId: updated.id,
      metadata: {
        name: updated.name,
        permissions: uniquePermissions,
      },
    },
    supabase
  );

  return {
    id: updated.id,
    organizationId: updated.organization_id,
    name: updated.name,
    description: updated.description,
    isSystemOwner: updated.is_system_owner,
    permissions: uniquePermissions,
    memberCount: count ?? 0,
    createdAt: updated.created_at,
  };
}

export async function deleteCustomOrganizationRole(params: {
  organizationId: string;
  actorUserId: string;
  actorIsOwner: boolean;
  roleId: string;
  reassignToRoleId?: string;
}): Promise<{ reassignedCount: number }> {
  const supabase = await createServerSupabaseClient();

  const { data: existing, error: lookupError } = await supabase
    .from("roles")
    .select("id, name, is_system_owner")
    .eq("id", params.roleId)
    .eq("organization_id", params.organizationId)
    .maybeSingle();

  if (lookupError || !existing) {
    throw new Error("No encontramos el rol indicado.");
  }

  if (existing.is_system_owner) {
    throw new Error("El rol propietario del sistema no se puede eliminar.");
  }

  const { count, error: countError } = await supabase
    .from("organization_members")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", params.organizationId)
    .eq("role_id", params.roleId);

  if (countError) {
    throw new Error(
      `No se pudo verificar si el rol tiene miembros asignados: ${countError.message}`
    );
  }

  const assignedCount = count ?? 0;
  let reassignedCount = 0;

  if (assignedCount > 0) {
    if (!params.reassignToRoleId) {
      throw new Error(
        `Este rol tiene ${assignedCount} miembro(s) asignado(s). Selecciona un rol destino para reasignarlos antes de eliminarlo.`
      );
    }
    if (params.reassignToRoleId === params.roleId) {
      throw new Error(
        "El rol destino para reasignación debe ser distinto al rol que deseas eliminar."
      );
    }

    const { data: targetRole, error: targetErr } = await supabase
      .from("roles")
      .select("id, name, is_system_owner")
      .eq("id", params.reassignToRoleId)
      .eq("organization_id", params.organizationId)
      .maybeSingle();

    if (targetErr || !targetRole) {
      throw new Error("El rol destino seleccionado no pertenece a tu organización.");
    }

    if (targetRole.is_system_owner && !params.actorIsOwner) {
      throw new Error(
        "Solo el propietario de la organización puede reasignar miembros al rol Propietario."
      );
    }

    const { error: reassignError } = await supabase
      .from("organization_members")
      .update({ role_id: targetRole.id })
      .eq("organization_id", params.organizationId)
      .eq("role_id", params.roleId);

    if (reassignError) {
      throw new Error(
        `No se pudieron reasignar los miembros del rol: ${reassignError.message}`
      );
    }

    reassignedCount = assignedCount;

    await recordAuditLog(
      {
        organizationId: params.organizationId,
        actorType: "user",
        actorId: params.actorUserId,
        action: "role.members_reassigned",
        entityType: "role",
        entityId: existing.id,
        metadata: {
          from_role_id: existing.id,
          from_role_name: existing.name,
          to_role_id: targetRole.id,
          to_role_name: targetRole.name,
          reassigned_count: reassignedCount,
        },
      },
      supabase
    );
  }

  const { error: deleteError } = await supabase
    .from("roles")
    .delete()
    .eq("id", params.roleId)
    .eq("organization_id", params.organizationId)
    .eq("is_system_owner", false);

  if (deleteError) {
    throw new Error(`No se pudo eliminar el rol: ${deleteError.message}`);
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "role.deleted",
      entityType: "role",
      entityId: existing.id,
      metadata: {
        name: existing.name,
        reassigned_count: reassignedCount,
      },
    },
    supabase
  );

  return { reassignedCount };
}

export async function listOrganizationMembersDetailed(
  organizationId: string
): Promise<TeamMemberItem[]> {
  const supabase = await createServerSupabaseClient();

  const [membersRes, rolesRes, pendingTasksRes] = await Promise.all([
    supabase
      .from("organization_members")
      .select(
        "id, organization_id, user_id, role_id, member_type, specialty, is_active, rating_avg, rating_count, created_at"
      )
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: true }),
    supabase
      .from("roles")
      .select("id, name, is_system_owner")
      .eq("organization_id", organizationId),
    supabase
      .from("tasks")
      .select("assigned_to")
      .eq("organization_id", organizationId)
      .eq("status", "pending")
      .not("assigned_to", "is", null),
  ]);

  if (membersRes.error) {
    throw new Error(
      `No se pudieron cargar los miembros del equipo: ${membersRes.error.message}`
    );
  }

  const members = membersRes.data ?? [];
  const userIds = members.map((m) => m.user_id);

  const usersRes =
    userIds.length > 0
      ? await supabase
          .from("users")
          .select("id, full_name, email, phone, must_change_password")
          .in("id", userIds)
      : { data: [], error: null };

  if (usersRes.error) {
    throw new Error(
      `No se pudieron cargar los perfiles de equipo: ${usersRes.error.message}`
    );
  }

  const usersMap = new Map(
    (usersRes.data ?? []).map((u) => [u.id, u])
  );
  const rolesMap = new Map(
    (rolesRes.data ?? []).map((r) => [r.id, r])
  );
  const pendingCountByUser = new Map<string, number>();
  for (const task of pendingTasksRes.data ?? []) {
    if (!task.assigned_to) continue;
    pendingCountByUser.set(
      task.assigned_to,
      (pendingCountByUser.get(task.assigned_to) ?? 0) + 1
    );
  }

  return members.map((member) => {
    const user = usersMap.get(member.user_id);
    const role = rolesMap.get(member.role_id);

    return {
      id: member.id,
      organizationId: member.organization_id,
      userId: member.user_id,
      fullName: user?.full_name ?? "Usuario",
      email: user?.email ?? "",
      phone: user?.phone ?? null,
      mustChangePassword: user?.must_change_password ?? false,
      roleId: member.role_id,
      roleName: role?.name ?? "Sin rol",
      isRoleSystemOwner: role?.is_system_owner ?? false,
      memberType: normalizeMemberType(member.member_type),
      specialty: member.specialty,
      isActive: member.is_active,
      ratingAvg: member.rating_avg !== null ? Number(member.rating_avg) : null,
      ratingCount: member.rating_count,
      pendingTasksCount: pendingCountByUser.get(member.user_id) ?? 0,
      createdAt: member.created_at,
    };
  });
}

export async function provisionTeamMemberRecords(params: {
  organizationId: string;
  actorUserId: string;
  newUserId: string;
  fullName: string;
  email: string;
  phone?: string;
  roleId: string;
  memberType: MemberType;
  specialty?: string;
}): Promise<TeamMemberItem> {
  const admin = createAdminSupabaseClient();
  let createdUser = false;

  try {
    const { data: roleRow, error: roleError } = await admin
      .from("roles")
      .select("id, name, is_system_owner")
      .eq("id", params.roleId)
      .eq("organization_id", params.organizationId)
      .single();

    if (roleError || !roleRow) {
      throw new Error("El rol seleccionado no pertenece a esta organización.");
    }

    const { error: userError } = await admin.from("users").insert({
      id: params.newUserId,
      email: params.email.trim().toLowerCase(),
      full_name: params.fullName.trim(),
      phone: params.phone?.trim() || null,
      must_change_password: true,
    });

    if (userError) {
      throw new Error(`No se pudo crear el perfil del miembro: ${userError.message}`);
    }
    createdUser = true;

    const { data: member, error: memberError } = await admin
      .from("organization_members")
      .insert({
        organization_id: params.organizationId,
        user_id: params.newUserId,
        role_id: params.roleId,
        member_type: params.memberType,
        specialty: params.specialty?.trim() || null,
        is_active: true,
        created_by: params.actorUserId,
      })
      .select(
        "id, organization_id, user_id, role_id, member_type, specialty, is_active, rating_avg, rating_count, created_at"
      )
      .single();

    if (memberError || !member) {
      throw new Error(
        `No se pudo vincular al miembro con la organización: ${
          memberError?.message ?? "sin datos"
        }`
      );
    }

    // Nunca guardar ni loguear contraseñas temporales en audit_logs
    await recordAuditLog(
      {
        organizationId: params.organizationId,
        actorType: "user",
        actorId: params.actorUserId,
        action: "team_member.created",
        entityType: "organization_member",
        entityId: member.id,
        metadata: {
          member_user_id: params.newUserId,
          email: params.email.trim().toLowerCase(),
          role_id: params.roleId,
          role_name: roleRow.name,
          member_type: params.memberType,
          must_change_password: true,
        },
      },
      admin
    );

    return {
      id: member.id,
      organizationId: member.organization_id,
      userId: member.user_id,
      fullName: params.fullName.trim(),
      email: params.email.trim().toLowerCase(),
      phone: params.phone?.trim() || null,
      mustChangePassword: true,
      roleId: member.role_id,
      roleName: roleRow.name,
      isRoleSystemOwner: roleRow.is_system_owner,
      memberType: normalizeMemberType(member.member_type),
      specialty: member.specialty,
      isActive: member.is_active,
      ratingAvg: null,
      ratingCount: 0,
      pendingTasksCount: 0,
      createdAt: member.created_at,
    };
  } catch (error) {
    if (createdUser) {
      await admin.from("users").delete().eq("id", params.newUserId);
    }
    throw error;
  }
}

export async function updateOrganizationMember(params: {
  organizationId: string;
  actorUserId: string;
  actorIsOwner: boolean;
  memberId: string;
  roleId: string;
  memberType: MemberType;
  specialty?: string;
  isActive: boolean;
}): Promise<void> {
  const supabase = await createServerSupabaseClient();

  const [memberRes, targetRoleRes] = await Promise.all([
    supabase
      .from("organization_members")
      .select("id, user_id, role_id, is_active")
      .eq("id", params.memberId)
      .eq("organization_id", params.organizationId)
      .maybeSingle(),
    supabase
      .from("roles")
      .select("id, name, is_system_owner")
      .eq("id", params.roleId)
      .eq("organization_id", params.organizationId)
      .maybeSingle(),
  ]);

  if (memberRes.error || !memberRes.data) {
    throw new Error("No encontramos al miembro en tu organización.");
  }

  if (targetRoleRes.error || !targetRoleRes.data) {
    throw new Error("El rol seleccionado no pertenece a tu organización.");
  }

  const existingMember = memberRes.data;
  const targetRole = targetRoleRes.data;

  const { data: currentRole } = await supabase
    .from("roles")
    .select("id, is_system_owner")
    .eq("id", existingMember.role_id)
    .eq("organization_id", params.organizationId)
    .maybeSingle();

  // Guardia anti-escalada en servidor (complementa RLS)
  if (!params.actorIsOwner) {
    if (currentRole?.is_system_owner) {
      throw new Error(
        "Solo un propietario del sistema puede modificar al propietario de la organización."
      );
    }
    if (targetRole.is_system_owner) {
      throw new Error(
        "Solo un propietario del sistema puede asignar el rol propietario."
      );
    }
  }

  if (existingMember.user_id === params.actorUserId && !params.isActive) {
    throw new Error("No puedes desactivar tu propia cuenta activa.");
  }

  if (currentRole?.is_system_owner && (!params.isActive || !targetRole.is_system_owner)) {
    const { count: ownerCount, error: ownerCountError } = await supabase
      .from("organization_members")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", params.organizationId)
      .eq("role_id", currentRole.id)
      .eq("is_active", true);

    if (ownerCountError) {
      throw new Error(
        `No se pudo verificar la cantidad de propietarios activos: ${ownerCountError.message}`
      );
    }

    if ((ownerCount ?? 0) <= 1) {
      throw new Error(
        "La organización debe conservar al menos un propietario activo."
      );
    }
  }

  const { error: updateError } = await supabase
    .from("organization_members")
    .update({
      role_id: params.roleId,
      member_type: params.memberType,
      specialty: params.specialty?.trim() || null,
      is_active: params.isActive,
    })
    .eq("id", params.memberId)
    .eq("organization_id", params.organizationId);

  if (updateError) {
    throw new Error(
      `No se pudo actualizar el miembro: ${updateError.message}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "team_member.updated",
      entityType: "organization_member",
      entityId: params.memberId,
      metadata: {
        role_id: params.roleId,
        role_name: targetRole.name,
        member_type: params.memberType,
        is_active: params.isActive,
      },
    },
    supabase
  );
}

export async function assignTaskToTeamMember(params: {
  organizationId: string;
  actorUserId: string;
  memberUserId: string;
  title: string;
  description?: string;
  priority: TaskPriority;
}): Promise<{ id: string }> {
  const supabase = await createServerSupabaseClient();

  const { data: targetMember } = await supabase
    .from("organization_members")
    .select("id, user_id")
    .eq("organization_id", params.organizationId)
    .eq("user_id", params.memberUserId)
    .eq("is_active", true)
    .maybeSingle();

  if (!targetMember) {
    throw new Error(
      "El destinatario no es un miembro activo de tu organización."
    );
  }

  const { data: task, error } = await supabase
    .from("tasks")
    .insert({
      organization_id: params.organizationId,
      assigned_to: params.memberUserId,
      created_by: params.actorUserId,
      title: params.title.trim(),
      description: params.description?.trim() || null,
      priority: params.priority,
      status: "pending",
    })
    .select("id, title, priority")
    .single();

  if (error || !task) {
    throw new Error(
      `No se pudo asignar la tarea: ${error?.message ?? "sin respuesta"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "task.assigned",
      entityType: "task",
      entityId: task.id,
      metadata: {
        assigned_to: params.memberUserId,
        title: task.title,
        priority: task.priority,
      },
    },
    supabase
  );

  return { id: task.id };
}

export async function getTeamMemberHistoryAndReviews(params: {
  organizationId: string;
  memberId: string;
  memberUserId: string;
}): Promise<MemberDetailData> {
  const supabase = await createServerSupabaseClient();

  const [tasksRes, auditRes, reviewsRes] = await Promise.all([
    supabase
      .from("tasks")
      .select("id, title, description, priority, status, created_at, completed_at")
      .eq("organization_id", params.organizationId)
      .eq("assigned_to", params.memberUserId)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("audit_logs")
      .select("id, action, entity_type, actor_type, created_at")
      .eq("organization_id", params.organizationId)
      .or(`actor_id.eq.${params.memberUserId},entity_id.eq.${params.memberId}`)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("service_reviews")
      .select("id, score, comment, source_channel, responded_at")
      .eq("organization_id", params.organizationId)
      .eq("member_id", params.memberId)
      .order("responded_at", { ascending: false })
      .limit(15),
  ]);

  if (tasksRes.error) {
    throw new Error(`Error al consultar tareas del miembro: ${tasksRes.error.message}`);
  }
  if (auditRes.error) {
    throw new Error(`Error al consultar auditoría del miembro: ${auditRes.error.message}`);
  }
  if (reviewsRes.error) {
    throw new Error(`Error al consultar reseñas del miembro: ${reviewsRes.error.message}`);
  }

  return {
    tasks: (tasksRes.data ?? []).map((t) => ({
      id: t.id,
      title: t.title,
      description: t.description,
      priority: t.priority,
      status: t.status,
      createdAt: t.created_at,
      completedAt: t.completed_at,
    })),
    auditLogs: (auditRes.data ?? []).map((a) => ({
      id: a.id,
      action: a.action,
      entityType: a.entity_type,
      actorType: a.actor_type,
      createdAt: a.created_at,
    })),
    reviews: (reviewsRes.data ?? []).map((r) => ({
      id: r.id,
      score: r.score,
      comment: r.comment,
      sourceChannel: r.source_channel,
      respondedAt: r.responded_at,
    })),
  };
}

export async function listActiveTeammatesDirectory(
  organizationId: string
): Promise<TeamMemberItem[]> {
  const supabase = await createServerSupabaseClient();

  const { data: members, error } = await supabase
    .from("organization_members")
    .select(
      "id, organization_id, user_id, role_id, member_type, specialty, is_active, created_at, users!organization_members_user_id_fkey(full_name), roles(name, is_system_owner)"
    )
    .eq("organization_id", organizationId)
    .eq("is_active", true)
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(
      `No se pudo cargar el directorio de equipo: ${error.message}`
    );
  }

  return (members ?? []).map((row) => {
    const user = Array.isArray(row.users) ? row.users[0] : row.users;
    const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    return {
      id: row.id,
      organizationId: row.organization_id,
      userId: row.user_id,
      fullName: user?.full_name ?? "Miembro",
      email: "",
      phone: null,
      mustChangePassword: false,
      roleId: row.role_id,
      roleName: role?.name ?? "Equipo",
      isRoleSystemOwner: Boolean(role?.is_system_owner),
      memberType: (row.member_type as TeamMemberItem["memberType"]) ?? "other",
      specialty: row.specialty ?? null,
      isActive: row.is_active,
      ratingAvg: null,
      ratingCount: 0,
      pendingTasksCount: 0,
      createdAt: row.created_at,
    };
  });
}

export async function listOrganizationTeamMessages(
  organizationId: string,
  limit = 100
): Promise<TeamMessageItem[]> {
  const supabase = await createServerSupabaseClient();

  // Ordenar DESC + revertir en memoria evita que los mensajes nuevos desaparezcan
  // al superar el límite de lectura.
  const { data: messages, error } = await supabase
    .from("team_messages")
    .select(
      "id, channel_scope, sender_user_id, recipient_user_id, body, created_at"
    )
    .eq("organization_id", organizationId)
    .in("channel_scope", ["general", "direct"])
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(
      `No se pudo cargar el chat interno de equipo: ${error.message}`
    );
  }

  const rows = [...(messages ?? [])].reverse();
  const userIds = Array.from(
    new Set(
      rows
        .flatMap((m) => [m.sender_user_id, m.recipient_user_id])
        .filter((id): id is string => Boolean(id))
    )
  );

  const usersRes =
    userIds.length > 0
      ? await supabase.from("users").select("id, full_name").in("id", userIds)
      : { data: [] };

  const namesMap = new Map(
    (usersRes.data ?? []).map((u) => [u.id, u.full_name])
  );

  return rows.map((row) => ({
    id: row.id,
    channelScope:
      row.channel_scope === "direct"
        ? "direct"
        : row.channel_scope === "work_order"
          ? "work_order"
          : "general",
    senderUserId: row.sender_user_id,
    senderName: namesMap.get(row.sender_user_id) ?? "Miembro",
    recipientUserId: row.recipient_user_id,
    recipientName: row.recipient_user_id
      ? (namesMap.get(row.recipient_user_id) ?? "Miembro")
      : null,
    body: row.body,
    createdAt: row.created_at,
  }));
}

export async function createTeamChatMessage(params: {
  organizationId: string;
  senderUserId: string;
  senderName: string;
  channelScope: "general" | "direct";
  recipientUserId?: string | null;
  body: string;
}): Promise<TeamMessageItem> {
  const supabase = await createServerSupabaseClient();
  let recipientName: string | null = null;

  if (params.channelScope === "direct") {
    if (!params.recipientUserId) {
      throw new Error("Debes seleccionar un compañero para el mensaje directo.");
    }

    const { data: recipientMember } = await supabase
      .from("organization_members")
      .select("user_id")
      .eq("organization_id", params.organizationId)
      .eq("user_id", params.recipientUserId)
      .eq("is_active", true)
      .maybeSingle();

    if (!recipientMember) {
      throw new Error(
        "El destinatario no pertenece a tu organización activa."
      );
    }

    const { data: recipientUser } = await supabase
      .from("users")
      .select("full_name")
      .eq("id", params.recipientUserId)
      .maybeSingle();

    recipientName = recipientUser?.full_name ?? "Miembro";
  }

  const { data: message, error } = await supabase
    .from("team_messages")
    .insert({
      organization_id: params.organizationId,
      channel_scope: params.channelScope,
      recipient_user_id:
        params.channelScope === "direct" ? (params.recipientUserId ?? null) : null,
      sender_user_id: params.senderUserId,
      body: params.body.trim(),
    })
    .select(
      "id, channel_scope, sender_user_id, recipient_user_id, body, created_at"
    )
    .single();

  if (error || !message) {
    throw new Error(
      `No se pudo enviar el mensaje de equipo: ${error?.message ?? "sin datos"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.senderUserId,
      action: "team_message.sent",
      entityType: "team_message",
      entityId: message.id,
      metadata: {
        channel_scope: params.channelScope,
        recipient_user_id: message.recipient_user_id,
      },
    },
    supabase
  );

  return {
    id: message.id,
    channelScope: params.channelScope,
    senderUserId: message.sender_user_id,
    senderName: params.senderName,
    recipientUserId: message.recipient_user_id,
    recipientName,
    body: message.body,
    createdAt: message.created_at,
  };
}
