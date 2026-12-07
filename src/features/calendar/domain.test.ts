import { describe, expect, it } from "vitest";
import {
  buildMonthGrid,
  buildWeekDays,
  formatWeekRangeHeadingEs,
  getContextualActionsForEventType,
  shiftCalendarHour,
} from "./domain";

describe("calendar domain helpers", () => {
  it("builds a Monday-first 42-cell month grid", () => {
    const grid = buildMonthGrid(2026, 11, "2026-12-07");
    expect(grid).toHaveLength(42);
    // 2026-12-01 is Tuesday -> grid starts on Monday 2026-11-30
    expect(grid[0]?.isoDate).toBe("2026-11-30");
    expect(grid[0]?.inCurrentMonth).toBe(false);
    expect(grid[1]?.isoDate).toBe("2026-12-01");
    expect(grid[1]?.inCurrentMonth).toBe(true);
    expect(grid.find((c) => c.isoDate === "2026-12-07")?.isToday).toBe(true);
  });

  it("builds exact Monday-Sunday week spanning two months", () => {
    const days = buildWeekDays("2026-12-02", "2026-12-02");
    expect(days).toHaveLength(7);
    expect(days[0]?.isoDate).toBe("2026-11-30");
    expect(days[0]?.weekdayShort).toBe("Lun");
    expect(days[6]?.isoDate).toBe("2026-12-06");
    expect(days[6]?.weekdayShort).toBe("Dom");
    expect(formatWeekRangeHeadingEs(days)).toBe("30 nov – 6 dic 2026");
  });

  it("builds exact Monday-Sunday week spanning two years (including Sunday anchor)", () => {
    const fromThu = buildWeekDays("2026-12-31", "2026-12-31");
    const fromSun = buildWeekDays("2027-01-03", "2026-12-31");

    expect(fromThu.map((d) => d.isoDate)).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ]);
    expect(fromSun.map((d) => d.isoDate)).toEqual(fromThu.map((d) => d.isoDate));
    expect(formatWeekRangeHeadingEs(fromThu)).toBe(
      "28 dic 2026 – 3 ene 2027"
    );
  });

  it("returns strictly contextual actions by event type", () => {
    expect(getContextualActionsForEventType("showing")).toEqual([
      "send_reminder",
      "confirm_meeting",
      "cancel_meeting",
      "reschedule",
    ]);
    expect(getContextualActionsForEventType("meeting")).toEqual([
      "send_reminder",
      "confirm_meeting",
      "cancel_meeting",
      "reschedule",
    ]);
    expect(getContextualActionsForEventType("deadline")).toEqual([
      "open_lease",
      "mark_handled",
    ]);
    expect(getContextualActionsForEventType("maintenance")).toEqual([
      "open_work_order",
      "mark_resolved",
    ]);
    expect(getContextualActionsForEventType("other")).toEqual([
      "complete",
      "cancel",
    ]);
  });

  it("shifts calendar hours safely within day bounds", () => {
    expect(shiftCalendarHour("10:00", 1)).toBe("11:00");
    expect(shiftCalendarHour("23:30", 1)).toBe("23:59");
    expect(shiftCalendarHour("00:30", -2)).toBe("00:00");
  });
});
