import { describe, expect, it } from "vitest";
import { calculateOwnerSettlement } from "@/features/contracts/domain";
import {
  summarizeBillingByCurrency,
  type FinancialEntrySummaryInput,
} from "./domain";

describe("summarizeBillingByCurrency — invariante contable sin doble conteo", () => {
  it("mantiene exactamente 1× comisión ($50.000) para alquiler $1.000.000 (5%) con $40.000 de mantenimiento a cargo propietario", () => {
    const settlement = calculateOwnerSettlement({
      rentAmount: 1_000_000,
      commissionPct: 5,
      deductionsAmount: 40_000,
    });

    expect(settlement).toEqual({
      grossRent: 1_000_000,
      commissionAmount: 50_000,
      deductionsAmount: 40_000,
      netOwnerAmount: 910_000,
    });

    const entries: FinancialEntrySummaryInput[] = [
      {
        entryType: "rent_income",
        direction: "inflow",
        status: "paid",
        amount: 1_000_000,
        netAmount: 1_000_000,
        commissionAmount: null,
        currency: "ARS",
        contractId: "contract-1",
        periodMonth: "2026-12-01",
      },
      {
        entryType: "maintenance_expense",
        direction: "outflow",
        status: "paid",
        amount: 40_000,
        netAmount: 40_000,
        commissionAmount: null,
        currency: "ARS",
        contractId: "contract-1",
        periodMonth: "2026-12-01",
      },
      {
        entryType: "owner_settlement",
        direction: "outflow",
        status: "paid",
        amount: settlement.grossRent,
        netAmount: settlement.netOwnerAmount,
        commissionAmount: settlement.commissionAmount,
        currency: "ARS",
        contractId: "contract-1",
        periodMonth: "2026-12-01",
      },
    ];

    const summary = summarizeBillingByCurrency(entries);

    expect(summary.ARS.inflowPaid).toBe(1_000_000);
    expect(summary.ARS.outflowPaid).toBe(950_000);
    expect(summary.ARS.netBalance).toBe(50_000);
    expect(summary.ARS.retainedCommissions).toBe(50_000);
    expect(summary.USD.netBalance).toBe(0);
  });

  it("retiene exactamente 1× comisión sin gastos de mantenimiento", () => {
    const entries: FinancialEntrySummaryInput[] = [
      {
        entryType: "rent_income",
        direction: "inflow",
        status: "paid",
        amount: 1_000_000,
        netAmount: 1_000_000,
        commissionAmount: null,
        currency: "ARS",
        contractId: "contract-2",
        periodMonth: "2026-12-01",
      },
      {
        entryType: "owner_settlement",
        direction: "outflow",
        status: "paid",
        amount: 1_000_000,
        netAmount: 950_000,
        commissionAmount: 50_000,
        currency: "ARS",
        contractId: "contract-2",
        periodMonth: "2026-12-01",
      },
    ];

    const summary = summarizeBillingByCurrency(entries);
    expect(summary.ARS.inflowPaid).toBe(1_000_000);
    expect(summary.ARS.outflowPaid).toBe(950_000);
    expect(summary.ARS.netBalance).toBe(50_000);
    expect(summary.ARS.retainedCommissions).toBe(50_000);
  });

  it("ignora asientos legados duplicados de commission_income del mismo contrato/período/moneda que un owner_settlement", () => {
    const entries: FinancialEntrySummaryInput[] = [
      {
        entryType: "rent_income",
        direction: "inflow",
        status: "paid",
        amount: 1_000_000,
        netAmount: 1_000_000,
        commissionAmount: null,
        currency: "ARS",
        contractId: "contract-legacy",
        periodMonth: "2026-11-01",
      },
      {
        entryType: "maintenance_expense",
        direction: "outflow",
        status: "paid",
        amount: 40_000,
        netAmount: 40_000,
        commissionAmount: null,
        currency: "ARS",
        contractId: "contract-legacy",
        periodMonth: "2026-11-01",
      },
      {
        entryType: "owner_settlement",
        direction: "outflow",
        status: "paid",
        amount: 1_000_000,
        netAmount: 910_000,
        commissionAmount: 50_000,
        currency: "ARS",
        contractId: "contract-legacy",
        periodMonth: "2026-11-01",
      },
      // Fila legada previa al fix: jamás debe llevar el neto a $100.000 (2×)
      {
        entryType: "commission_income",
        direction: "inflow",
        status: "paid",
        amount: 50_000,
        netAmount: 50_000,
        commissionAmount: null,
        currency: "ARS",
        contractId: "contract-legacy",
        periodMonth: "2026-11-01",
      },
    ];

    const summary = summarizeBillingByCurrency(entries);
    expect(summary.ARS.inflowPaid).toBe(1_000_000);
    expect(summary.ARS.outflowPaid).toBe(950_000);
    expect(summary.ARS.netBalance).toBe(50_000);
    expect(summary.ARS.retainedCommissions).toBe(50_000);
  });

  it("sí contabiliza commission_income independiente (venta o firma sin owner_settlement) y excluye anulados", () => {
    const entries: FinancialEntrySummaryInput[] = [
      {
        entryType: "commission_income",
        direction: "inflow",
        status: "paid",
        amount: 4_500,
        netAmount: 4_500,
        commissionAmount: null,
        currency: "USD",
        contractId: null,
        periodMonth: "2026-12-01",
      },
      {
        entryType: "operating_expense",
        direction: "outflow",
        status: "paid",
        amount: 500,
        netAmount: 500,
        commissionAmount: null,
        currency: "USD",
        contractId: null,
        periodMonth: "2026-12-01",
      },
      {
        entryType: "other_income",
        direction: "inflow",
        status: "canceled",
        amount: 9_999,
        netAmount: 9_999,
        commissionAmount: null,
        currency: "USD",
        contractId: null,
        periodMonth: "2026-12-01",
      },
      {
        entryType: "rent_income",
        direction: "inflow",
        status: "overdue",
        amount: 1_200,
        netAmount: 1_200,
        commissionAmount: null,
        currency: "USD",
        contractId: "contract-usd",
        periodMonth: "2026-12-01",
      },
    ];

    const summary = summarizeBillingByCurrency(entries);
    expect(summary.USD.inflowPaid).toBe(4_500);
    expect(summary.USD.outflowPaid).toBe(500);
    expect(summary.USD.netBalance).toBe(4_000);
    expect(summary.USD.retainedCommissions).toBe(4_500);
    expect(summary.USD.pendingCount).toBe(1);
    expect(summary.USD.pendingAmount).toBe(1_200);
  });
});
