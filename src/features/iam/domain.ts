import type { PermissionKey } from "@/shared/auth/permissions";
import type { Currency, MemberType, Region } from "@/shared/db/types";

export const OWNER_ROLE_NAME = "Propietario";
export const OWNER_ROLE_DESCRIPTION =
  "Rol fundador de la organización con acceso completo a todos los módulos.";

export interface RoleTemplatePreset {
  id: string;
  name: string;
  description: string;
  permissions: readonly PermissionKey[];
}

export const ROLE_PRESETS: readonly RoleTemplatePreset[] = [
  {
    id: "reception",
    name: "Recepción",
    description:
      "Atención al público, agenda, contactos, inbox, chat interno y Gest AI acotado.",
    permissions: [
      "dashboard:read",
      "properties:read",
      "contacts:read",
      "contacts:write",
      "calendar:read",
      "calendar:write",
      "chat:read",
      "chat:write",
      "ai:use",
    ],
  },
  {
    id: "sales",
    name: "Asesor Comercial",
    description:
      "Propiedades, contactos, embudo comercial, inbox, agenda y Gest AI.",
    permissions: [
      "dashboard:read",
      "properties:read",
      "properties:write",
      "contacts:read",
      "contacts:write",
      "deals:read",
      "deals:write",
      "chat:read",
      "chat:write",
      "calendar:read",
      "calendar:write",
      "ai:use",
    ],
  },
  {
    id: "admin",
    name: "Administración y Alquileres",
    description:
      "Contratos de alquiler, cobros, liquidaciones, facturación y mantenimiento.",
    permissions: [
      "dashboard:read",
      "properties:read",
      "contacts:read",
      "contacts:write",
      "leases:read",
      "leases:write",
      "billing:read",
      "billing:write",
      "maintenance:read",
      "maintenance:write",
      "calendar:read",
      "calendar:write",
      "ai:use",
      "logs:read",
    ],
  },
  {
    id: "maintenance",
    name: "Mantenimiento",
    description:
      "Órdenes de trabajo, visitas técnicas en calendario y chat interno.",
    permissions: [
      "dashboard:read",
      "properties:read",
      "maintenance:read",
      "maintenance:write",
      "calendar:read",
      "calendar:write",
    ],
  },
  {
    id: "readonly",
    name: "Solo Lectura",
    description:
      "Consulta de operación sin permisos de edición ni mutaciones.",
    permissions: [
      "dashboard:read",
      "properties:read",
      "contacts:read",
      "deals:read",
      "chat:read",
      "leases:read",
      "billing:read",
      "maintenance:read",
      "calendar:read",
    ],
  },
];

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
  const trimmed = nextPath.trim();
  if (
    !trimmed ||
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return "/";
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, "http://localhost");
  } catch {
    return "/";
  }

  if (parsed.origin !== "http://localhost" || !parsed.pathname.startsWith("/")) {
    return "/";
  }

  if (
    parsed.pathname === "/login" ||
    parsed.pathname.startsWith("/login/") ||
    parsed.pathname === "/register" ||
    parsed.pathname.startsWith("/register/") ||
    parsed.pathname === "/change-password" ||
    parsed.pathname.startsWith("/change-password/")
  ) {
    return "/";
  }

  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}
