import type { Currency } from "@/shared/db/types";

export type ContractStatus =
  | "draft"
  | "active"
  | "expiring"
  | "terminated"
  | "expired";

export type AdjustmentIndex = "ICL" | "IPC" | "FIXED" | "NONE";

export const CONTRACT_STATUS_META: Record<
  ContractStatus,
  { label: string; badgeClass: string }
> = {
  draft: {
    label: "Borrador",
    badgeClass:
      "border-zinc-300/80 bg-zinc-200/60 text-zinc-700 dark:border-white/[0.1] dark:bg-white/[0.06] dark:text-zinc-300",
  },
  active: {
    label: "Vigente",
    badgeClass:
      "border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  },
  expiring: {
    label: "Por vencer",
    badgeClass:
      "border-amber-500/30 bg-amber-500/12 text-amber-800 dark:text-amber-300",
  },
  terminated: {
    label: "Rescindido",
    badgeClass:
      "border-red-500/25 bg-red-500/12 text-red-700 dark:text-red-300",
  },
  expired: {
    label: "Vencido",
    badgeClass:
      "border-zinc-300/80 bg-zinc-200/60 text-zinc-500 dark:border-white/[0.08] dark:bg-white/[0.05] dark:text-zinc-400",
  },
};

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function calculateOwnerSettlement(params: {
  rentAmount: number;
  commissionPct: number;
  deductionsAmount: number;
}): {
  grossRent: number;
  commissionAmount: number;
  deductionsAmount: number;
  netOwnerAmount: number;
} {
  const grossRent = roundMoney(Math.max(params.rentAmount, 0));
  const commissionAmount = roundMoney(
    (grossRent * Math.min(Math.max(params.commissionPct, 0), 100)) / 100
  );
  const deductionsAmount = roundMoney(Math.max(params.deductionsAmount, 0));
  const netOwnerAmount = roundMoney(
    grossRent - commissionAmount - deductionsAmount
  );

  return {
    grossRent,
    commissionAmount,
    deductionsAmount,
    netOwnerAmount,
  };
}

export function calculateAdjustedRent(
  currentRent: number,
  pct: number
): number {
  return roundMoney(Math.max(0, currentRent * (1 + pct / 100)));
}

export interface ContractSettlementSummary {
  id: string;
  periodMonth: string | null;
  grossAmount: number;
  commissionAmount: number;
  deductionsAmount: number;
  netAmount: number;
  currency: Currency;
  pdfSignedUrl: string | null;
  sentViaWhatsAppAt: string | null;
  createdAt: string;
}

export interface ContractSurveySummary {
  id: string;
  periodLabel: string;
  status: string;
  score: number | null;
  feedback: string | null;
  scheduledSendAt: string;
  respondedAt: string | null;
}

export interface ContractViewItem {
  id: string;
  status: ContractStatus;
  startDate: string;
  endDate: string;
  monthlyRent: number;
  currency: Currency;
  securityDeposit: number | null;
  ownerCommissionPct: number;
  paymentDueDay: number;
  adjustmentIndex: AdjustmentIndex;
  adjustmentFrequencyMonths: number | null;
  nextAdjustmentDate: string | null;
  lastAdjustmentPct: number | null;
  lastAdjustmentAt: string | null;
  notes: string | null;
  propertyId: string;
  propertyTitle: string;
  propertyAddress: string | null;
  tenantContactId: string;
  tenantName: string;
  tenantPhone: string | null;
  ownerContactId: string | null;
  ownerName: string | null;
  ownerPhone: string | null;
  paidCurrentMonth: boolean;
  pendingOwnerMaintenanceTotal: number;
  settlements: ContractSettlementSummary[];
  surveys: ContractSurveySummary[];
}

export interface LeaseSelectOption {
  id: string;
  label: string;
  secondary?: string | null;
  ownerContactId?: string | null;
}

export interface LeasesWorkspaceData {
  contracts: ContractViewItem[];
  properties: LeaseSelectOption[];
  contacts: LeaseSelectOption[];
  currentMonthIso: string;
  defaultCurrency: Currency;
  organizationName: string;
  zernioConfigured: boolean;
  canWriteBilling: boolean;
}

export function computeDaysUntil(isoDate: string | null, nowIso: string): number | null {
  if (!isoDate) return null;
  const target = new Date(`${isoDate}T12:00:00`).getTime();
  const base = new Date(`${nowIso}T12:00:00`).getTime();
  if (Number.isNaN(target) || Number.isNaN(base)) return null;
  return Math.round((target - base) / (24 * 60 * 60 * 1000));
}
