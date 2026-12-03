import type { Currency, DealStage } from "@/shared/db/types";
import { extractIsoDateInTimezone } from "@/shared/lib/dates";

export type DealStatus = "open" | "won" | "lost";
export type PipelineDateRange = "day" | "week" | "month" | "all";

export interface DealStageMeta {
  key: DealStage;
  label: string;
  shortLabel: string;
  description: string;
  accentClass: string;
  dotClass: string;
}

export const DEAL_STAGE_COLUMNS: readonly DealStageMeta[] = [
  {
    key: "ai_qualified",
    label: "Leads calificados por IA",
    shortLabel: "Calificados IA",
    description: "Consultas filtradas listas para primer contacto o visita",
    accentClass:
      "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300",
    dotClass: "bg-emerald-500 dark:bg-emerald-400",
  },
  {
    key: "visit_pending",
    label: "Visita pendiente",
    shortLabel: "Visita pendiente",
    description: "Recorridos pactados o por confirmar en agenda",
    accentClass:
      "border-sky-500/25 bg-sky-500/10 text-sky-700 dark:border-sky-400/25 dark:bg-sky-400/10 dark:text-sky-300",
    dotClass: "bg-sky-500 dark:bg-sky-400",
  },
  {
    key: "negotiation",
    label: "Negociación",
    shortLabel: "Negociación",
    description: "Ofertas, contraofertas y revisión de condiciones",
    accentClass:
      "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-300",
    dotClass: "bg-amber-500 dark:bg-amber-400",
  },
  {
    key: "reserved",
    label: "Reservado",
    shortLabel: "Reservado",
    description: "Seña tomada y documentación en curso",
    accentClass:
      "border-violet-500/25 bg-violet-500/10 text-violet-700 dark:border-violet-400/25 dark:bg-violet-400/10 dark:text-violet-300",
    dotClass: "bg-violet-500 dark:bg-violet-400",
  },
  {
    key: "closed",
    label: "Cerrado",
    shortLabel: "Cerrado",
    description: "Operación firmada, escriturada o contrato activo",
    accentClass:
      "border-zinc-300/80 bg-zinc-200/60 text-zinc-700 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-zinc-200",
    dotClass: "bg-zinc-500 dark:bg-zinc-300",
  },
] as const;

export const DEAL_STATUS_LABELS: Record<DealStatus, string> = {
  open: "Abierta",
  won: "Ganada",
  lost: "Perdida",
};

export function normalizeDealStage(value: string | null | undefined): DealStage {
  if (
    value === "ai_qualified" ||
    value === "visit_pending" ||
    value === "negotiation" ||
    value === "reserved" ||
    value === "closed"
  ) {
    return value;
  }
  return "ai_qualified";
}

export function normalizeDealStatus(
  value: string | null | undefined
): DealStatus {
  if (value === "open" || value === "won" || value === "lost") {
    return value;
  }
  return "open";
}

export interface DealCardItem {
  id: string;
  title: string;
  stage: DealStage;
  status: DealStatus;
  estimatedValue: number | null;
  currency: Currency;
  nextStep: string | null;
  lastStatusNote: string | null;
  aiSummary: string | null;
  aiAnalyzedAt: string | null;
  stageChangedAt: string;
  expectedCloseDate: string | null;
  createdAt: string;
  contactId: string | null;
  contactName: string | null;
  contactPhone: string | null;
  propertyId: string | null;
  propertyTitle: string | null;
  propertyCode: string | null;
  assignedTo: string | null;
  assignedAgentName: string | null;
  conversationId: string | null;
}

export interface PipelineOptionItem {
  id: string;
  label: string;
  secondary?: string | null;
  assignedAgentId?: string | null;
}

export interface PipelineWorkspaceData {
  deals: DealCardItem[];
  contacts: PipelineOptionItem[];
  properties: PipelineOptionItem[];
  agents: PipelineOptionItem[];
  defaultCurrency: Currency;
  organizationTimezone: string;
  todayIso: string;
  canWrite: boolean;
}

export function matchesPipelineDateFilter(
  deal: DealCardItem,
  range: PipelineDateRange,
  selectedDateIso: string,
  timezone: string
): boolean {
  if (range === "all") return true;

  const targetMs = Date.parse(`${selectedDateIso}T12:00:00Z`);
  if (Number.isNaN(targetMs)) return true;
  const targetMonth = selectedDateIso.slice(0, 7);

  const candidateIsoDates = [
    extractIsoDateInTimezone(deal.stageChangedAt, timezone),
    extractIsoDateInTimezone(deal.createdAt, timezone),
  ];
  if (deal.expectedCloseDate) {
    candidateIsoDates.push(deal.expectedCloseDate);
  }

  return candidateIsoDates.some((candidateIso) => {
    if (range === "day") {
      return candidateIso === selectedDateIso;
    }

    if (range === "week") {
      const candidateMs = Date.parse(`${candidateIso}T12:00:00Z`);
      if (Number.isNaN(candidateMs)) return false;
      return Math.abs(targetMs - candidateMs) <= 7 * 24 * 60 * 60 * 1000;
    }

    return candidateIso.slice(0, 7) === targetMonth;
  });
}

export function computePipelineValueByCurrency(deals: DealCardItem[]): {
  USD: number;
  ARS: number;
} {
  return deals.reduce(
    (acc, deal) => {
      if (deal.estimatedValue && deal.status !== "lost") {
        acc[deal.currency] += deal.estimatedValue;
      }
      return acc;
    },
    { USD: 0, ARS: 0 }
  );
}
