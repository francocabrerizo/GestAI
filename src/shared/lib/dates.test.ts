import { describe, expect, it } from "vitest";
import {
  addMonthsToIsoDate,
  DEFAULT_TIMEZONE_BY_REGION,
  evaluateBusinessHoursForAi,
  extractIsoDateInTimezone,
  extractTimeInTimezone,
  getOrgCurrentMonthIso,
  getOrgPeriodMonthDate,
  getOrgTodayIsoDate,
  localDateTimeToUtcIso,
  resolveOrganizationTimezone,
  shiftIsoDateDays,
} from "./dates";

describe("shared/lib/dates — zona horaria multi-tenant y horarios comerciales", () => {
  it("resuelve zonas horarias válidas y aplica defaults por región", () => {
    expect(
      resolveOrganizationTimezone("America/Argentina/Buenos_Aires", "US")
    ).toBe("America/Argentina/Buenos_Aires");
    expect(resolveOrganizationTimezone("Invalid/Timezone", "US")).toBe(
      DEFAULT_TIMEZONE_BY_REGION.US
    );
    expect(resolveOrganizationTimezone(null, "AR")).toBe(
      DEFAULT_TIMEZONE_BY_REGION.AR
    );
  });

  it("evita el bug de salto de día UTC a las 21:00 ART (00:00 UTC)", () => {
    // 2026-12-04 01:30 UTC === 2026-12-03 22:30 en Buenos Aires (UTC-3)
    // y === 2026-12-03 20:30 en New York (EST, UTC-5)
    const lateNightUtc = new Date("2026-12-04T01:30:00.000Z");

    expect(
      getOrgTodayIsoDate("America/Argentina/Buenos_Aires", lateNightUtc)
    ).toBe("2026-12-03");
    expect(getOrgTodayIsoDate("America/New_York", lateNightUtc)).toBe(
      "2026-12-03"
    );
    expect(
      extractTimeInTimezone(
        lateNightUtc.toISOString(),
        "America/Argentina/Buenos_Aires"
      )
    ).toBe("22:30");
    expect(
      extractTimeInTimezone(lateNightUtc.toISOString(), "America/New_York")
    ).toBe("20:30");
  });

  it("evita reinicio prematuro de mes a las 22:00 del último día del mes en ART", () => {
    // 2026-12-01 01:00 UTC === 2026-11-30 22:00 en Buenos Aires
    const monthBoundaryUtc = new Date("2026-12-01T01:00:00.000Z");

    expect(
      getOrgCurrentMonthIso("America/Argentina/Buenos_Aires", monthBoundaryUtc)
    ).toBe("2026-11");
    expect(
      getOrgPeriodMonthDate("America/Argentina/Buenos_Aires", monthBoundaryUtc)
    ).toBe("2026-11-01");
  });

  it("convierte fecha y hora de pared a UTC ISO con exactitud en AR y US (con DST)", () => {
    // Buenos Aires siempre es UTC-3
    const baUtc = localDateTimeToUtcIso(
      "2026-12-03",
      "14:30",
      "America/Argentina/Buenos_Aires"
    );
    expect(baUtc).toBe("2026-12-03T17:30:00.000Z");
    expect(
      extractIsoDateInTimezone(baUtc, "America/Argentina/Buenos_Aires")
    ).toBe("2026-12-03");
    expect(extractTimeInTimezone(baUtc, "America/Argentina/Buenos_Aires")).toBe(
      "14:30"
    );

    // New York en invierno (diciembre = EST, UTC-5)
    const nyWinterUtc = localDateTimeToUtcIso(
      "2026-12-03",
      "14:30",
      "America/New_York"
    );
    expect(nyWinterUtc).toBe("2026-12-03T19:30:00.000Z");

    // New York en verano (julio = EDT, UTC-4)
    const nySummerUtc = localDateTimeToUtcIso(
      "2026-07-15",
      "14:30",
      "America/New_York"
    );
    expect(nySummerUtc).toBe("2026-07-15T18:30:00.000Z");
    expect(extractTimeInTimezone(nySummerUtc, "America/New_York")).toBe(
      "14:30"
    );
  });

  it("suma meses y días respetando fin de mes y años bisiestos", () => {
    expect(addMonthsToIsoDate("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsToIsoDate("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonthsToIsoDate("2026-11-15", 3)).toBe("2027-02-15");
    expect(shiftIsoDateDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftIsoDateDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("evalúa organizations.business_hours para auto-respuesta de Gest AI", () => {
    // 2026-12-03 es jueves (thu). 15:00 UTC = 12:00 en Buenos Aires.
    const thursdayNoonArt = new Date("2026-12-03T15:00:00.000Z");
    // 2026-12-04 00:30 UTC = jueves 21:30 en Buenos Aires (fuera de horario 09-18).
    const thursdayNightArt = new Date("2026-12-04T00:30:00.000Z");
    // 2026-12-06 15:00 UTC = domingo 12:00 en Buenos Aires.
    const sundayNoonArt = new Date("2026-12-06T15:00:00.000Z");

    // Sin configuración ({}) -> permite 24/7
    const emptyEval = evaluateBusinessHoursForAi(
      {},
      "America/Argentina/Buenos_Aires",
      thursdayNightArt
    );
    expect(emptyEval.allowAiAutoReply).toBe(true);

    const scheduleConfig = {
      mode: "after_hours_only",
      days: {
        thu: { start: "09:00", end: "18:00" },
        sun: { closed: true },
      },
    };

    // Modo after_hours_only: bloquea a las 12:00 del jueves, habilita a las 21:30 y el domingo cerrado
    expect(
      evaluateBusinessHoursForAi(
        scheduleConfig,
        "America/Argentina/Buenos_Aires",
        thursdayNoonArt
      ).allowAiAutoReply
    ).toBe(false);

    expect(
      evaluateBusinessHoursForAi(
        scheduleConfig,
        "America/Argentina/Buenos_Aires",
        thursdayNightArt
      ).allowAiAutoReply
    ).toBe(true);

    expect(
      evaluateBusinessHoursForAi(
        scheduleConfig,
        "America/Argentina/Buenos_Aires",
        sundayNoonArt
      ).allowAiAutoReply
    ).toBe(true);

    // Modo business_hours_only: habilita a las 12:00 del jueves, bloquea a las 21:30
    const businessOnly = {
      ...scheduleConfig,
      mode: "business_hours_only",
    };
    expect(
      evaluateBusinessHoursForAi(
        businessOnly,
        "America/Argentina/Buenos_Aires",
        thursdayNoonArt
      ).allowAiAutoReply
    ).toBe(true);
    expect(
      evaluateBusinessHoursForAi(
        businessOnly,
        "America/Argentina/Buenos_Aires",
        thursdayNightArt
      ).allowAiAutoReply
    ).toBe(false);
  });
});
