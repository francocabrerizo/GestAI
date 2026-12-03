export const PERMISSIONS = {
  DASHBOARD_READ: "dashboard:read",
  PROPERTIES_READ: "properties:read",
  PROPERTIES_WRITE: "properties:write",
  CONTACTS_READ: "contacts:read",
  CONTACTS_WRITE: "contacts:write",
  TEAM_MANAGE: "team:manage",
  DEALS_READ: "deals:read",
  CHAT_WRITE: "chat:write",
  LEASES_READ: "leases:read",
  BILLING_READ: "billing:read",
  BILLING_WRITE: "billing:write",
  MAINTENANCE_WRITE: "maintenance:write",
  CALENDAR_READ: "calendar:read",
  CALENDAR_WRITE: "calendar:write",
  AI_USE: "ai:use",
  LOGS_READ: "logs:read",
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ALL_PERMISSIONS: readonly PermissionKey[] =
  Object.values(PERMISSIONS);

export const PERMISSION_LABELS: Record<PermissionKey, string> = {
  "dashboard:read": "Ver dashboard",
  "properties:read": "Ver propiedades",
  "properties:write": "Editar propiedades",
  "contacts:read": "Ver contactos",
  "contacts:write": "Editar contactos",
  "team:manage": "Gestionar equipo y roles",
  "deals:read": "Ver embudo comercial",
  "chat:write": "Usar chat operativo",
  "leases:read": "Ver alquileres y contratos",
  "billing:read": "Ver facturación y caja",
  "billing:write": "Registrar y editar facturación",
  "maintenance:write": "Gestionar mantenimiento",
  "calendar:read": "Ver calendario",
  "calendar:write": "Crear y editar eventos de calendario",
  "ai:use": "Usar asistente Gest AI",
  "logs:read": "Ver auditoría y registros",
};

export interface PermissionGroup {
  id: string;
  label: string;
  permissions: readonly PermissionKey[];
}

export const PERMISSION_GROUPS: readonly PermissionGroup[] = [
  {
    id: "core",
    label: "Operación diaria",
    permissions: [PERMISSIONS.DASHBOARD_READ, PERMISSIONS.CALENDAR_READ, PERMISSIONS.CALENDAR_WRITE],
  },
  {
    id: "commercial",
    label: "Cartera y comercial",
    permissions: [
      PERMISSIONS.PROPERTIES_READ,
      PERMISSIONS.PROPERTIES_WRITE,
      PERMISSIONS.CONTACTS_READ,
      PERMISSIONS.CONTACTS_WRITE,
      PERMISSIONS.DEALS_READ,
      PERMISSIONS.CHAT_WRITE,
    ],
  },
  {
    id: "operations",
    label: "Alquileres, caja y mantenimiento",
    permissions: [
      PERMISSIONS.LEASES_READ,
      PERMISSIONS.BILLING_READ,
      PERMISSIONS.BILLING_WRITE,
      PERMISSIONS.MAINTENANCE_WRITE,
    ],
  },
  {
    id: "governance",
    label: "Equipo, IA y trazabilidad",
    permissions: [PERMISSIONS.TEAM_MANAGE, PERMISSIONS.AI_USE, PERMISSIONS.LOGS_READ],
  },
];

export interface PermissionSubject {
  permissions: readonly string[];
  role?: {
    isSystemOwner: boolean;
  };
}

export function isPermissionKey(value: string): value is PermissionKey {
  return (ALL_PERMISSIONS as readonly string[]).includes(value);
}

export function hasPermission(
  subject: PermissionSubject | readonly string[],
  permission: PermissionKey
): boolean {
  if (Array.isArray(subject)) {
    return subject.includes(permission);
  }

  const normalized = subject as PermissionSubject;
  if (normalized.role?.isSystemOwner) {
    return true;
  }

  return normalized.permissions.includes(permission);
}

export function hasAnyPermission(
  subject: PermissionSubject | readonly string[],
  permissions: readonly PermissionKey[]
): boolean {
  return permissions.some((permission) => hasPermission(subject, permission));
}

export function assertPermission(
  subject: PermissionSubject | readonly string[],
  permission: PermissionKey
): void {
  if (!hasPermission(subject, permission)) {
    throw new Error(
      `Permiso insuficiente: se requiere "${permission}" para ejecutar esta acción.`
    );
  }
}
