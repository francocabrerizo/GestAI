import type { Currency } from "@/shared/db/types";

export type FinancialEntryType =
  | "rent_income"
  | "commission_income"
  | "owner_settlement"
  | "maintenance_expense"
  | "operating_expense"
  | "other_income"
  | "other_expense";

export type FinancialDirection = "inflow" | "outflow";
export type FinancialStatus = "pending" | "paid" | "overdue" | "canceled";

export const ENTRY_TYPE_LABELS: Record<FinancialEntryType, string> = {
  rent_income: "Cobro de alquiler",
  commission_income: "Comisión inmobiliaria",
  owner_settlement: "Liquidación a propietario",
  maintenance_expense: "Gasto de mantenimiento",
  operating_expense: "Gasto operativo",
  other_income: "Otro ingreso",
  other_expense: "Otro egreso",
};

export const ENTRY_TYPE_DEFAULT_DIRECTION: Record<
  FinancialEntryType,
  FinancialDirection
> = {
  rent_income: "inflow",
  commission_income: "inflow",
  owner_settlement: "outflow",
  maintenance_expense: "outflow",
  operating_expense: "outflow",
  other_income: "inflow",
  other_expense: "outflow",
};

export const FINANCIAL_STATUS_META: Record<
  FinancialStatus,
  { label: string; badgeClass: string }
> = {
  paid: {
    label: "Pagado",
    badgeClass:
      "border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/12 dark:text-emerald-300",
  },
  pending: {
    label: "Pendiente",
    badgeClass:
      "border-amber-500/25 bg-amber-500/12 text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/12 dark:text-amber-300",
  },
  overdue: {
    label: "Vencido",
    badgeClass:
      "border-red-500/25 bg-red-500/12 text-red-700 dark:border-red-400/25 dark:bg-red-400/12 dark:text-red-300",
  },
  canceled: {
    label: "Anulado",
    badgeClass:
      "border-zinc-300/80 bg-zinc-200/60 text-zinc-600 dark:border-white/[0.1] dark:bg-white/[0.06] dark:text-zinc-400",
  },
};

export function normalizeEntryType(value: string): FinancialEntryType {
  if (
    value === "rent_income" ||
    value === "commission_income" ||
    value === "owner_settlement" ||
    value === "maintenance_expense" ||
    value === "operating_expense" ||
    value === "other_income" ||
    value === "other_expense"
  ) {
    return value;
  }
  return "other_income";
}

export function normalizeFinancialStatus(value: string): FinancialStatus {
  if (
    value === "pending" ||
    value === "paid" ||
    value === "overdue" ||
    value === "canceled"
  ) {
    return value;
  }
  return "pending";
}

export interface FinancialEntryViewItem {
  id: string;
  entryType: FinancialEntryType;
  direction: FinancialDirection;
  status: FinancialStatus;
  periodMonth: string | null;
  dueDate: string | null;
  paidAt: string | null;
  amount: number;
  currency: Currency;
  commissionAmount: number | null;
  deductionsAmount: number | null;
  netAmount: number | null;
  paymentMethod: string | null;
  description: string | null;
  propertyId: string | null;
  propertyTitle: string | null;
  contactId: string | null;
  contactName: string | null;
  contractId: string | null;
  receiptSignedUrl: string | null;
  settlementPdfSignedUrl: string | null;
  settlementSentViaWhatsappAt: string | null;
  createdAt: string;
}

export interface BillingOptionItem {
  id: string;
  label: string;
}

export interface BillingWorkspaceData {
  entries: FinancialEntryViewItem[];
  properties: BillingOptionItem[];
  contacts: BillingOptionItem[];
  defaultCurrency: Currency;
  canWrite: boolean;
  currentMonthIso: string;
  organizationTimezone: string;
}

export interface CurrencyTotals {
  inflowPaid: number;
  outflowPaid: number;
  pendingCount: number;
  pendingAmount: number;
}

export function summarizeBillingByCurrency(
  entries: FinancialEntryViewItem[]
): Record<Currency, CurrencyTotals> {
  const result: Record<Currency, CurrencyTotals> = {
    USD: { inflowPaid: 0, outflowPaid: 0, pendingCount: 0, pendingAmount: 0 },
    ARS: { inflowPaid: 0, outflowPaid: 0, pendingCount: 0, pendingAmount: 0 },
  };

  for (const entry of entries) {
    if (entry.status === "canceled") continue;
    const bucket = result[entry.currency];
    const effectiveAmount =
      entry.entryType === "owner_settlement" && entry.netAmount !== null
        ? entry.netAmount
        : entry.amount;

    if (entry.status === "paid") {
      if (entry.direction === "inflow") {
        bucket.inflowPaid += effectiveAmount;
      } else {
        bucket.outflowPaid += effectiveAmount;
      }
    } else if (entry.status === "pending" || entry.status === "overdue") {
      bucket.pendingCount += 1;
      bucket.pendingAmount += effectiveAmount;
    }
  }

  return result;
}
