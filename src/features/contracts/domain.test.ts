import { describe, expect, it } from "vitest";
import {
  applyPercentageInCents,
  calculateAdjustedRent,
  calculateOwnerSettlement,
  computeDaysUntil,
  fromCents,
  roundMoney,
  toCents,
} from "./domain";

describe("contracts/domain — aritmética monetaria en centavos enteros", () => {
  it("elimina la deriva IEEE-754 en conversiones y redondeos", () => {
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
    expect(toCents(19.99)).toBe(1999);
    expect(toCents(100.1)).toBe(10010);
    expect(toCents(333333.33)).toBe(33333333);
    expect(fromCents(33333333)).toBe(333333.33);
    expect(roundMoney(Number.NaN)).toBe(0);
  });

  it("aplica porcentajes con redondeo exacto en puntos básicos", () => {
    // 5% de 100.000,00 = 5.000,00
    expect(applyPercentageInCents(toCents(100000), 5)).toBe(500000);
    // 7.5% de 333.333,33 = 24.999,99975 -> 25.000,00 exacto
    expect(applyPercentageInCents(toCents(333333.33), 7.5)).toBe(2500000);
    // 4.25% de 1.250,50 = 53.14625 -> 53,15
    expect(applyPercentageInCents(toCents(1250.5), 4.25)).toBe(5315);
    // Half-away-from-zero: 0.50% de 1,00 = 0,005 -> 0,01
    expect(applyPercentageInCents(toCents(1), 0.5)).toBe(1);
  });

  it("calcula liquidación a propietario: Alquiler - Comisión % - Gastos = Neto", () => {
    const res = calculateOwnerSettlement({
      rentAmount: 850000,
      commissionPct: 5,
      deductionsAmount: 42500.5,
    });

    expect(res.grossRent).toBe(850000);
    expect(res.commissionAmount).toBe(42500);
    expect(res.deductionsAmount).toBe(42500.5);
    expect(res.netOwnerAmount).toBe(764999.5);
    expect(
      roundMoney(res.commissionAmount + res.deductionsAmount + res.netOwnerAmount)
    ).toBe(res.grossRent);
  });

  it("mantiene exactitud contable con porcentajes fraccionarios y decimales en USD", () => {
    const res = calculateOwnerSettlement({
      rentAmount: 1450.75,
      commissionPct: 6.25,
      deductionsAmount: 89.99,
    });

    // 1450.75 * 6.25% = 90.671875 -> 90.67
    expect(res.commissionAmount).toBe(90.67);
    expect(res.deductionsAmount).toBe(89.99);
    // 1450.75 - 90.67 - 89.99 = 1270.09
    expect(res.netOwnerAmount).toBe(1270.09);
    expect(
      roundMoney(res.commissionAmount + res.deductionsAmount + res.netOwnerAmount)
    ).toBe(res.grossRent);
  });

  it("soporta gastos mayores al alquiler (neto negativo) y acota comisión entre 0% y 100%", () => {
    const negativeNet = calculateOwnerSettlement({
      rentAmount: 100000,
      commissionPct: 5,
      deductionsAmount: 120000,
    });
    expect(negativeNet.netOwnerAmount).toBe(-25000);

    const clampedHigh = calculateOwnerSettlement({
      rentAmount: 1000,
      commissionPct: 140,
      deductionsAmount: 0,
    });
    expect(clampedHigh.commissionAmount).toBe(1000);
    expect(clampedHigh.netOwnerAmount).toBe(0);

    const clampedLow = calculateOwnerSettlement({
      rentAmount: 1000,
      commissionPct: -10,
      deductionsAmount: -50,
    });
    expect(clampedLow.commissionAmount).toBe(0);
    expect(clampedLow.deductionsAmount).toBe(0);
    expect(clampedLow.netOwnerAmount).toBe(1000);
  });

  it("calcula ajustes por índice ICL/IPC con precisión de centavos", () => {
    expect(calculateAdjustedRent(500000, 12.5)).toBe(562500);
    expect(calculateAdjustedRent(420000.5, 33.33)).toBe(559986.67);
    expect(calculateAdjustedRent(1200, 0)).toBe(1200);
    expect(calculateAdjustedRent(1000, -150)).toBe(0);
  });

  it("calcula días restantes de vencimiento / ajuste correctamente", () => {
    expect(computeDaysUntil("2026-12-10", "2026-12-03")).toBe(7);
    expect(computeDaysUntil("2026-12-03", "2026-12-03")).toBe(0);
    expect(computeDaysUntil("2026-12-01", "2026-12-03")).toBe(-2);
    expect(computeDaysUntil(null, "2026-12-03")).toBeNull();
  });
});
