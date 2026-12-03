import type { Currency } from "@/shared/db/types";

export type WorkOrderCategory =
  | "plumbing"
  | "electrical"
  | "hvac"
  | "painting"
  | "locksmith"
  | "appliance"
  | "general";

export type WorkOrderPriority = "urgent" | "high" | "medium" | "low";
export type WorkOrderStatus =
  | "open"
  | "scheduled"
  | "in_progress"
  | "completed"
  | "canceled";
export type WorkOrderChargedTo = "owner" | "tenant" | "agency";

export const WORK_ORDER_CATEGORY_LABELS: Record<WorkOrderCategory, string> = {
  plumbing: "Plomería",
  electrical: "Electricidad",
  hvac: "Climatización / A/A",
  painting: "Pintura",
  locksmith: "Cerrajería",
  appliance: "Electrodomésticos",
  general: "General",
};

export const WORK_ORDER_STATUS_META: Record<
  WorkOrderStatus,
  { label: string; badgeClass: string }
> = {
  open: {
    label: "Abierta",
    badgeClass:
      "border-amber-500/25 bg-amber-500/12 text-amber-800 dark:text-amber-300",
  },
  scheduled: {
    label: "Programada",
    badgeClass:
      "border-sky-500/25 bg-sky-500/12 text-sky-700 dark:text-sky-300",
  },
  in_progress: {
    label: "En curso",
    badgeClass:
      "border-violet-500/25 bg-violet-500/12 text-violet-700 dark:text-violet-300",
  },
  completed: {
    label: "Completada",
    badgeClass:
      "border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  },
  canceled: {
    label: "Cancelada",
    badgeClass:
      "border-zinc-300/80 bg-zinc-200/60 text-zinc-600 dark:border-white/[0.1] dark:bg-white/[0.06] dark:text-zinc-400",
  },
};

export const CHARGED_TO_LABELS: Record<WorkOrderChargedTo, string> = {
  owner: "Propietario",
  tenant: "Inquilino",
  agency: "Inmobiliaria",
};

export interface WorkOrderViewItem {
  id: string;
  title: string;
  description: string | null;
  category: WorkOrderCategory;
  priority: WorkOrderPriority;
  status: WorkOrderStatus;
  scheduledFor: string | null;
  completedAt: string | null;
  estimatedCost: number | null;
  actualCost: number | null;
  currency: Currency;
  chargedTo: WorkOrderChargedTo;
  propertyId: string;
  propertyTitle: string;
  contractId: string | null;
  reportedByContactId: string | null;
  reportedByName: string | null;
  assignedMemberId: string | null;
  assignedMemberName: string | null;
  reviewScore: number | null;
  reviewComment: string | null;
  createdAt: string;
}

export interface MaintenanceOption {
  id: string;
  label: string;
  secondary?: string | null;
}

export interface MaintenanceWorkspaceData {
  workOrders: WorkOrderViewItem[];
  properties: MaintenanceOption[];
  contracts: MaintenanceOption[];
  contacts: MaintenanceOption[];
  members: MaintenanceOption[];
  defaultCurrency: Currency;
  canWrite: boolean;
  organizationTimezone: string;
}
