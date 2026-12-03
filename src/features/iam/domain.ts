import type { PermissionKey } from "@/shared/auth/permissions";
import type { Currency, MemberType, Region } from "@/shared/db/types";

export const OWNER_ROLE_NAME = "Propietario";
export const OWNER_ROLE_DESCRIPTION =
  "Rol fundador de la organización con acceso completo a todos los módulos.";

export const MEMBER_TYPE_LABELS: Record<MemberType, string> = {
  broker: "Broker / Dirección",
  admin: "Administración / Facturación",
  sales: "Atención al Público / Ventas",
  maintenance: "Mantenimiento / Técnico",
  marketing: "Marketing",
  other: "Operaciones",
};

export function normalizeMemberType(value: string): MemberType {
  if (
    value === "broker" ||
    value === "admin" ||
    value === "sales" ||
    value === "maintenance" ||
    value === "marketing" ||
    value === "other"
  ) {
    return value;
  }
  return "other";
}

export interface RoleWithPermissions {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  isSystemOwner: boolean;
  permissions: PermissionKey[];
  memberCount: number;
  createdAt: string;
}

export interface TeamMemberItem {
  id: string;
  organizationId: string;
  userId: string;
  fullName: string;
  email: string;
  phone: string | null;
  mustChangePassword: boolean;
  roleId: string;
  roleName: string;
  isRoleSystemOwner: boolean;
  memberType: MemberType;
  specialty: string | null;
  isActive: boolean;
  ratingAvg: number | null;
  ratingCount: number;
  pendingTasksCount: number;
  createdAt: string;
}

export interface TeamMessageItem {
  id: string;
  channelScope: "general" | "direct" | "work_order";
  senderUserId: string;
  senderName: string;
  recipientUserId: string | null;
  recipientName: string | null;
  body: string;
  createdAt: string;
}

export interface MemberReviewItem {
  id: string;
  score: number;
  comment: string | null;
  sourceChannel: string;
  respondedAt: string;
}

export interface MemberTaskSummary {
  id: string;
  title: string;
  description: string | null;
  priority: string;
  status: string;
  createdAt: string;
  completedAt: string | null;
}

export interface MemberAuditSummary {
  id: string;
  action: string;
  entityType: string;
  actorType: string;
  createdAt: string;
}

export interface MemberDetailData {
  tasks: MemberTaskSummary[];
  auditLogs: MemberAuditSummary[];
  reviews: MemberReviewItem[];
}

export function deriveDefaultCurrency(region: Region): Currency {
  return region === "US" ? "USD" : "ARS";
}

export function slugifyOrganizationName(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);

  return base || "inmobiliaria";
}

export function buildUniqueOrganizationSlug(name: string): string {
  const base = slugifyOrganizationName(name);
  const suffix = crypto.randomUUID().slice(0, 6);
  return `${base}-${suffix}`;
}

export function sanitizeNextPath(nextPath?: string | null): string {
  if (!nextPath) return "/";
  if (!nextPath.startsWith("/") || nextPath.startsWith("//")) {
    return "/";
  }
  if (
    nextPath.startsWith("/login") ||
    nextPath.startsWith("/register") ||
    nextPath.startsWith("/change-password")
  ) {
    return "/";
  }
  return nextPath;
}
