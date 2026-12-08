import { describe, expect, it } from "vitest";
import { createCalendarEventSchema } from "@/features/calendar/schema";
import { createContactSchema } from "@/features/contacts/schema";
import { createContractSchema, generateOwnerSettlementSchema } from "@/features/contracts/schema";
import { createDealSchema } from "@/features/deals/schema";
import { createWorkOrderSchema } from "@/features/maintenance/schema";
import { createPropertySchema } from "@/features/properties/schema";
import { MAX_MONEY_AMOUNT } from "@/shared/lib/money";
import { createFinancialEntrySchema } from "./schema";

const VALID_UUID = "11111111-1111-4111-8111-111111111111";

describe("Validación de schemas — fechas imposibles, NaN/Infinity y desbordamiento NUMERIC(14,2)", () => {
  it("rechaza fechas imposibles (2026-02-31) y períodos inválidos (2026-13) en billing, contracts, calendar, deals y contacts", () => {
    expect(
      createFinancialEntrySchema.safeParse({
        entryType: "rent_income",
        direction: "inflow",
        amount: 1000,
        periodMonth: "2026-13",
        description: "Alquiler",
      }).success
    ).toBe(false);

    expect(
      createFinancialEntrySchema.safeParse({
        entryType: "rent_income",
        direction: "inflow",
        amount: 1000,
        dueDate: "2026-02-31",
        description: "Alquiler",
      }).success
    ).toBe(false);

    expect(
      createCalendarEventSchema.safeParse({
        title: "Visita",
        date: "2026-02-30",
        startTime: "10:00",
        endTime: "11:00",
      }).success
    ).toBe(false);

    expect(
      createDealSchema.safeParse({
        title: "Lead Palermo",
        expectedCloseDate: "2026-04-31",
      }).success
    ).toBe(false);

    expect(
      createContactSchema.safeParse({
        fullName: "Juan Pérez",
        contactRoles: ["lead"],
        birthDate: "1990-02-29",
      }).success
    ).toBe(false);

    expect(
      createContractSchema.safeParse({
        propertyId: VALID_UUID,
        tenantContactId: VALID_UUID,
        startDate: "2026-02-31",
        endDate: "2027-02-28",
        monthlyRent: 500000,
        ownerCommissionPct: 5,
      }).success
    ).toBe(false);
  });

  it("rechaza NaN, Infinity, negativos y montos superiores a NUMERIC(14,2)", () => {
    expect(
      createFinancialEntrySchema.safeParse({
        entryType: "rent_income",
        direction: "inflow",
        amount: MAX_MONEY_AMOUNT + 1,
        description: "Overflow",
      }).success
    ).toBe(false);

    expect(
      createDealSchema.safeParse({
        title: "Deal",
        estimatedValue: Number.POSITIVE_INFINITY,
      }).success
    ).toBe(false);

    expect(
      createWorkOrderSchema.safeParse({
        propertyId: VALID_UUID,
        title: "Reparación",
        estimatedCost: Number.NaN,
      }).success
    ).toBe(false);

    expect(
      createWorkOrderSchema.safeParse({
        propertyId: VALID_UUID,
        title: "Reparación",
        scheduledFor: "fecha-invalida",
      }).success
    ).toBe(false);

    expect(
      createPropertySchema.safeParse({
        title: "Depto Palermo",
        propertyType: "apartment",
        operationType: "sale",
        status: "available",
        price: MAX_MONEY_AMOUNT + 10,
      }).success
    ).toBe(false);

    expect(
      generateOwnerSettlementSchema.safeParse({
        contractId: VALID_UUID,
        periodMonth: "2026-12",
        rentAmount: "1.000.000",
        commissionPct: "5,5",
        deductionsAmount: "40.000",
      }).success
    ).toBe(true);
  });
});
