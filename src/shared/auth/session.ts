import { cache } from "react";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import {
  normalizeCurrency,
  normalizeRegion,
  type Currency,
  type Region,
} from "@/shared/db/types";
import { resolveOrganizationTimezone } from "@/shared/lib/dates";
import {
  ALL_PERMISSIONS,
  isPermissionKey,
  type PermissionKey,
} from "./permissions";
import { getAuthenticatedIdentity } from "./provider";

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  mustChangePassword: boolean;
}

export interface AuthOrganization {
  id: string;
  name: string;
  slug: string;
  defaultRegion: Region;
  defaultCurrency: Currency;
  timezone: string;
}

export interface AuthMember {
  id: string;
  organizationId: string;
  userId: string;
  roleId: string;
  isActive: boolean;
}

export interface AuthRole {
  id: string;
  name: string;
  description: string | null;
  isSystemOwner: boolean;
}

export interface AuthContext {
  user: AuthUser;
  organization: AuthOrganization;
  member: AuthMember;
  role: AuthRole;
  permissions: PermissionKey[];
}

export interface GetAuthContextOptions {
  /** Permitido únicamente en /change-password y su Server Action. */
  allowPendingPasswordChange?: boolean;
}

const resolveAuthContext = cache(async (): Promise<AuthContext | null> => {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    return null;
  }

  const supabase = await createServerSupabaseClient();

  const [userRes, membershipRes] = await Promise.all([
    supabase
      .from("users")
      .select("id, email, full_name, phone, must_change_password")
      .eq("id", identity.id)
      .maybeSingle(),
    supabase
      .from("organization_members")
      .select("id, organization_id, user_id, role_id, is_active, created_at")
      .eq("user_id", identity.id)
      .eq("is_active", true)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);

  if (
    userRes.error ||
    !userRes.data ||
    membershipRes.error ||
    !membershipRes.data
  ) {
    return null;
  }

  const membership = membershipRes.data;

  const [orgRes, roleRes, rolePermissionsRes] = await Promise.all([
    supabase
      .from("organizations")
      .select("id, name, slug, default_region, default_currency, timezone")
      .eq("id", membership.organization_id)
      .maybeSingle(),
    supabase
      .from("roles")
      .select("id, name, description, is_system_owner")
      .eq("id", membership.role_id)
      .eq("organization_id", membership.organization_id)
      .maybeSingle(),
    supabase
      .from("role_permissions")
      .select("permission_key")
      .eq("role_id", membership.role_id)
      .eq("organization_id", membership.organization_id),
  ]);

  if (
    orgRes.error ||
    !orgRes.data ||
    roleRes.error ||
    !roleRes.data ||
    rolePermissionsRes.error
  ) {
    return null;
  }

  const grantedFromDb = (rolePermissionsRes.data ?? [])
    .map((row) => row.permission_key)
    .filter(isPermissionKey);

  const permissions: PermissionKey[] = roleRes.data.is_system_owner
    ? Array.from(new Set<PermissionKey>([...ALL_PERMISSIONS, ...grantedFromDb]))
    : grantedFromDb;

  return {
    user: {
      id: userRes.data.id,
      email: userRes.data.email,
      fullName: userRes.data.full_name,
      phone: userRes.data.phone,
      mustChangePassword: userRes.data.must_change_password,
    },
    organization: {
      id: orgRes.data.id,
      name: orgRes.data.name,
      slug: orgRes.data.slug,
      defaultRegion: normalizeRegion(orgRes.data.default_region),
      defaultCurrency: normalizeCurrency(orgRes.data.default_currency),
      timezone: resolveOrganizationTimezone(
        orgRes.data.timezone,
        normalizeRegion(orgRes.data.default_region)
      ),
    },
    member: {
      id: membership.id,
      organizationId: membership.organization_id,
      userId: membership.user_id,
      roleId: membership.role_id,
      isActive: membership.is_active,
    },
    role: {
      id: roleRes.data.id,
      name: roleRes.data.name,
      description: roleRes.data.description,
      isSystemOwner: roleRes.data.is_system_owner,
    },
    permissions,
  };
});

export async function getOptionalAuthContext(): Promise<AuthContext | null> {
  return resolveAuthContext();
}

export async function getAuthContext(
  options?: GetAuthContextOptions
): Promise<AuthContext> {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    redirect("/login");
  }

  const ctx = await resolveAuthContext();
  if (!ctx) {
    redirect("/login?reason=session_incomplete");
  }

  if (ctx.user.mustChangePassword && !options?.allowPendingPasswordChange) {
    redirect("/change-password");
  }

  return ctx;
}
