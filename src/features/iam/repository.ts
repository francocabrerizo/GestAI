import { recordAuditLog } from "@/shared/audit";
import { ALL_PERMISSIONS } from "@/shared/auth/permissions";
import { createAdminSupabaseClient } from "@/shared/db/supabase-admin";
import type { Currency, Region } from "@/shared/db/types";
import {
  buildUniqueOrganizationSlug,
  OWNER_ROLE_DESCRIPTION,
  OWNER_ROLE_NAME,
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
 * Ejecuta el onboarding inicial de un broker en una secuencia transaccional
 * con limpieza automática (rollback compensatorio) si cualquier paso falla.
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
    // Rollback compensatorio en orden inverso para evitar registros huérfanos
    if (createdOrgId) {
      await admin.from("organizations").delete().eq("id", createdOrgId);
    }
    if (createdUser) {
      await admin.from("users").delete().eq("id", input.userId);
    }
    throw error;
  }
}
