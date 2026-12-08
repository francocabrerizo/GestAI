import { describe, expect, it } from "vitest";
import {
  escapeSqlLikePattern,
  isValidIsoCalendarDate,
  isValidIsoYearMonth,
} from "./tenant-guards";

describe("tenant-guards — sanitización LIKE y validación de fechas calendario", () => {
  it("escapa comodines SQL LIKE/ILIKE (%, _, \\)", () => {
    expect(escapeSqlLikePattern("user_100%@test\\domain")).toBe(
      "user\\_100\\%@test\\\\domain"
    );
    expect(escapeSqlLikePattern("PROP-2026")).toBe("PROP-2026");
  });

  it("valida fechas reales del calendario ISO y rechaza días imposibles", () => {
    expect(isValidIsoCalendarDate("2026-02-28")).toBe(true);
    expect(isValidIsoCalendarDate("2024-02-29")).toBe(true); // bisiesto
    expect(isValidIsoCalendarDate("2026-12-31")).toBe(true);

    expect(isValidIsoCalendarDate("2026-02-29")).toBe(false); // no bisiesto
    expect(isValidIsoCalendarDate("2026-02-31")).toBe(false);
    expect(isValidIsoCalendarDate("2026-04-31")).toBe(false);
    expect(isValidIsoCalendarDate("2026-13-01")).toBe(false);
    expect(isValidIsoCalendarDate("2026-00-10")).toBe(false);
    expect(isValidIsoCalendarDate("not-a-date")).toBe(false);
  });

  it("valida períodos AAAA-MM estrictos (mes 01..12)", () => {
    expect(isValidIsoYearMonth("2026-01")).toBe(true);
    expect(isValidIsoYearMonth("2026-12")).toBe(true);

    expect(isValidIsoYearMonth("2026-00")).toBe(false);
    expect(isValidIsoYearMonth("2026-13")).toBe(false);
    expect(isValidIsoYearMonth("2026-1")).toBe(false);
    expect(isValidIsoYearMonth("2026-01-01")).toBe(false);
  });
});
