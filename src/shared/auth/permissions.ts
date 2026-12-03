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
  MAINTENANCE_WRITE: "maintenance:write",
  CALENDAR_READ: "calendar:read",
  CALENDAR_WRITE: "calendar:write",
  AI_USE: "ai:use",
  LOGS_READ: "logs:read",
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ALL_PERMISSIONS: readonly PermissionKey[] = Object.values(
  PERMISSIONS
);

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
  "billing:read": "Ver facturación y cobranzas",
  "maintenance:write": "Gestionar mantenimiento",
  "calendar:read": "Ver calendario",
  "calendar:write": "Crear y editar eventos de calendario",
  "ai:use": "Usar asistente Gest AI",
  "logs:read": "Ver auditoría y registros",
};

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
