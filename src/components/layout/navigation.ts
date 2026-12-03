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
  | "calendar"
  | "ai";

export interface CrmNavItem {
  label: string;
  href: string;
  permission: PermissionKey;
  icon: NavIconKey;
  description: string;
}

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
    icon: "properties",
    description: "Cartera de inmuebles, fichas técnicas y activos multimedia.",
  },
  {
    label: "Contactos",
    href: "/contacts",
    permission: PERMISSIONS.CONTACTS_READ,
    icon: "contacts",
    description: "Propietarios, inquilinos, leads calificados y escribanos.",
  },
  {
    label: "Mi equipo",
    href: "/team",
    permission: PERMISSIONS.TEAM_MANAGE,
    icon: "team",
    description: "Gestión de brokers, roles dinámicos y permisos por organización.",
  },
  {
    label: "Mi embudo",
    href: "/pipeline",
    permission: PERMISSIONS.DEALS_READ,
    icon: "pipeline",
    description: "Seguimiento de operaciones de alquiler y compraventa.",
  },
  {
    label: "Chat",
    href: "/chat",
    permission: PERMISSIONS.CHAT_WRITE,
    icon: "chat",
    description: "Conversaciones omnicanal con clientes y seguimiento asistido.",
  },
  {
    label: "Alquileres",
    href: "/leases",
    permission: PERMISSIONS.LEASES_READ,
    icon: "leases",
    description: "Contratos vigentes, ajustes IPC/ICL y control de cobranzas.",
  },
  {
    label: "Mantenimiento",
    href: "/maintenance",
    permission: PERMISSIONS.MAINTENANCE_WRITE,
    icon: "maintenance",
    description: "Tickets de reparación, presupuestos y proveedores.",
  },
  {
    label: "Calendario",
    href: "/calendar",
    permission: PERMISSIONS.CALENDAR_READ,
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
