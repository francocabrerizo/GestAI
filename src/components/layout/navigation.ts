import { PERMISSIONS, type PermissionKey } from "@/shared/auth/permissions";

export type NavIconKey =
  | "dashboard"
  | "properties"
  | "contacts"
  | "team"
  | "pipeline"
  | "chat"
  | "leases"
  | "maintenance"
  | "billing"
  | "calendar"
  | "ai";

export interface CrmNavItem {
  label: string;
  href: string;
  permission: PermissionKey;
  anyPermissions?: readonly PermissionKey[];
  allowAnyActiveMember?: boolean;
  icon: NavIconKey;
  description: string;
}

/** 11 secciones oficiales de la barra lateral (BRIEF.md) */
export const CRM_NAV_ITEMS: readonly CrmNavItem[] = [
  {
    label: "Dashboard",
    href: "/",
    permission: PERMISSIONS.DASHBOARD_READ,
    icon: "dashboard",
    description: "Pulso operativo, tareas prioritarias y cronograma diario.",
  },
  {
    label: "Mis propiedades",
    href: "/properties",
    permission: PERMISSIONS.PROPERTIES_READ,
    anyPermissions: [PERMISSIONS.PROPERTIES_READ, PERMISSIONS.PROPERTIES_WRITE],
    icon: "properties",
    description: "Cartera de inmuebles, fichas técnicas y activos multimedia.",
  },
  {
    label: "Contactos",
    href: "/contacts",
    permission: PERMISSIONS.CONTACTS_READ,
    anyPermissions: [PERMISSIONS.CONTACTS_READ, PERMISSIONS.CONTACTS_WRITE],
    icon: "contacts",
    description: "Propietarios, inquilinos, leads calificados y escribanos.",
  },
  {
    label: "Mi equipo",
    href: "/team",
    permission: PERMISSIONS.TEAM_MANAGE,
    allowAnyActiveMember: true,
    icon: "team",
    description: "Gestión de brokers, roles dinámicos, permisos y chat interno.",
  },
  {
    label: "Mi embudo",
    href: "/pipeline",
    permission: PERMISSIONS.DEALS_READ,
    anyPermissions: [PERMISSIONS.DEALS_READ, PERMISSIONS.DEALS_WRITE],
    icon: "pipeline",
    description: "Seguimiento de operaciones de alquiler y compraventa.",
  },
  {
    label: "Chat",
    href: "/chat",
    permission: PERMISSIONS.CHAT_READ,
    anyPermissions: [PERMISSIONS.CHAT_READ, PERMISSIONS.CHAT_WRITE],
    icon: "chat",
    description: "Conversaciones omnicanal con clientes y Human Takeover.",
  },
  {
    label: "Alquileres",
    href: "/leases",
    permission: PERMISSIONS.LEASES_READ,
    anyPermissions: [PERMISSIONS.LEASES_READ, PERMISSIONS.LEASES_WRITE],
    icon: "leases",
    description: "Contratos vigentes, ajustes ICL/IPC y control de cobranzas.",
  },
  {
    label: "Mantenimiento",
    href: "/maintenance",
    permission: PERMISSIONS.MAINTENANCE_READ,
    anyPermissions: [PERMISSIONS.MAINTENANCE_READ, PERMISSIONS.MAINTENANCE_WRITE],
    icon: "maintenance",
    description: "Órdenes de trabajo, técnicos y calificaciones post-visita.",
  },
  {
    label: "Facturación",
    href: "/billing",
    permission: PERMISSIONS.BILLING_READ,
    anyPermissions: [PERMISSIONS.BILLING_READ, PERMISSIONS.BILLING_WRITE],
    icon: "billing",
    description: "Ingresos, comisiones, liquidaciones, comprobantes y costos.",
  },
  {
    label: "Calendario",
    href: "/calendar",
    permission: PERMISSIONS.CALENDAR_READ,
    anyPermissions: [PERMISSIONS.CALENDAR_READ, PERMISSIONS.CALENDAR_WRITE],
    icon: "calendar",
    description: "Agenda mes a mes de visitas, firmas y vencimientos con avisos 24h.",
  },
  {
    label: "Gest AI",
    href: "/ai",
    permission: PERMISSIONS.AI_USE,
    icon: "ai",
    description: "Centro de propuestas con confirmación humana y auditoría de IA.",
  },
];
