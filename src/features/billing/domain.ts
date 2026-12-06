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
  hasReceipt: boolean;
  hasSettlementPdf: boolean;
  settlementSentViaWhatsappAt: string | null;
  createdAt: string;
}

export interface BillingOptionItem {
  id: string;
  label: string;
}

export interface CurrencyTotals {
  inflowPaid: number;
  outflowPaid: number;
  netBalance: number;
  retainedCommissions: number;
  pendingCount: number;
  pendingAmount: number;
}

export interface BillingWorkspaceData {
  entries: FinancialEntryViewItem[];
  totalsByCurrency: Record<Currency, CurrencyTotals>;
  totalEntriesCount: number;
  properties: BillingOptionItem[];
  contacts: BillingOptionItem[];
  defaultCurrency: Currency;
  canWrite: boolean;
  currentMonthIso: string;
  organizationTimezone: string;
}

export interface FinancialEntrySummaryInput {
  entryType: FinancialEntryType;
  direction: FinancialDirection;
  status: FinancialStatus;
  amount: number;
  netAmount: number | null;
  commissionAmount: number | null;
  currency: Currency;
  contractId: string | null;
  periodMonth: string | null;
}

function toCents(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round((amount + Number.EPSILON) * 100);
}

function fromCents(cents: number): number {
  if (!Number.isFinite(cents)) return 0;
  return Math.round(cents) / 100;
}

function buildSettlementCommissionKey(
  contractId: string,
  periodMonth: string,
  currency: Currency
): string {
  return `${contractId}|${periodMonth.slice(0, 7)}|${currency}`;
}

/**
 * Resume ingresos, egresos, balance neto y comisiones retenidas por moneda sin mezclar USD/ARS.
 * Convención contable única:
 * - `rent_income` (inflow bruto) - `owner_settlement` (outflow neto al propietario)
 *   - `maintenance_expense` (outflow al técnico) = 1× comisión retenida por la inmobiliaria.
 * - `commission_income` suma únicamente cuando es un honorario independiente (venta/firma)
 *   y nunca duplica una comisión ya retenida dentro de un `owner_settlement` no anulado
 *   del mismo contrato, período y moneda (protección ante asientos históricos legados).
 */
export function summarizeBillingByCurrency(
  entries: readonly FinancialEntrySummaryInput[]
): Record<Currency, CurrencyTotals> {
  const settledCommissionKeys = new Set<string>();
  for (const entry of entries) {
    if (
      entry.status !== "canceled" &&
      entry.entryType === "owner_settlement" &&
      entry.contractId &&
      entry.periodMonth &&
      (entry.commissionAmount ?? 0) > 0
    ) {
      settledCommissionKeys.add(
        buildSettlementCommissionKey(
          entry.contractId,
          entry.periodMonth,
          entry.currency
        )
      );
    }
  }

  const centsBuckets: Record<
    Currency,
    {
      inflowPaid: number;
      outflowPaid: number;
      retainedCommissions: number;
      pendingCount: number;
      pendingAmount: number;
    }
  > = {
    USD: {
      inflowPaid: 0,
      outflowPaid: 0,
      retainedCommissions: 0,
      pendingCount: 0,
      pendingAmount: 0,
    },
    ARS: {
      inflowPaid: 0,
      outflowPaid: 0,
      retainedCommissions: 0,
      pendingCount: 0,
      pendingAmount: 0,
    },
  };

  for (const entry of entries) {
    if (entry.status === "canceled") continue;

    // Protección contable: omitir `commission_income` redundante ya absorbida en un `owner_settlement`
    if (
      entry.entryType === "commission_income" &&
      entry.contractId &&
      entry.periodMonth &&
      settledCommissionKeys.has(
        buildSettlementCommissionKey(
          entry.contractId,
          entry.periodMonth,
          entry.currency
        )
      )
    ) {
      continue;
    }

    const bucket = centsBuckets[entry.currency];
    const effectiveCents =
      entry.entryType === "owner_settlement" && entry.netAmount !== null
        ? toCents(entry.netAmount)
        : toCents(entry.amount);

    if (entry.status === "paid") {
      if (entry.direction === "inflow") {
        bucket.inflowPaid += effectiveCents;
        if (entry.entryType === "commission_income") {
          bucket.retainedCommissions += effectiveCents;
        }
      } else {
        bucket.outflowPaid += effectiveCents;
        if (
          entry.entryType === "owner_settlement" &&
          entry.commissionAmount !== null &&
          entry.commissionAmount > 0
        ) {
          bucket.retainedCommissions += toCents(entry.commissionAmount);
        }
      }
    } else if (entry.status === "pending" || entry.status === "overdue") {
      bucket.pendingCount += 1;
      bucket.pendingAmount += effectiveCents;
    }
  }

  return {
    USD: {
      inflowPaid: fromCents(centsBuckets.USD.inflowPaid),
      outflowPaid: fromCents(centsBuckets.USD.outflowPaid),
      netBalance: fromCents(
        centsBuckets.USD.inflowPaid - centsBuckets.USD.outflowPaid
      ),
      retainedCommissions: fromCents(centsBuckets.USD.retainedCommissions),
      pendingCount: centsBuckets.USD.pendingCount,
      pendingAmount: fromCents(centsBuckets.USD.pendingAmount),
    },
    ARS: {
      inflowPaid: fromCents(centsBuckets.ARS.inflowPaid),
      outflowPaid: fromCents(centsBuckets.ARS.outflowPaid),
      netBalance: fromCents(
        centsBuckets.ARS.inflowPaid - centsBuckets.ARS.outflowPaid
      ),
      retainedCommissions: fromCents(centsBuckets.ARS.retainedCommissions),
      pendingCount: centsBuckets.ARS.pendingCount,
      pendingAmount: fromCents(centsBuckets.ARS.pendingAmount),
    },
  };
}
