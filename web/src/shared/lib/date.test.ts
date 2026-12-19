import { describe, expect, it } from "vitest";

import {
  addDays,
  daysInclusive,
  formatDateRu,
  formatDateShort,
  isCalendarDate,
  parseCalendarDate,
} from "./date";

describe("date", () => {
  it("распознаёт только календарные даты YYYY-MM-DD", () => {
    expect(isCalendarDate("2026-10-31")).toBe(true);
    expect(isCalendarDate("2027-01-01")).toBe(true);
    expect(isCalendarDate("2026-02-30")).toBe(false);
    expect(isCalendarDate("31.10.2026")).toBe(false);
    expect(isCalendarDate("2026-1-1")).toBe(false);
  });

  it("сдвигает даты через границы месяца и года без сдвига часового пояса", () => {
    expect(addDays("2026-10-31", 1)).toBe("2026-11-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
  });

  it("считает длительность включительно", () => {
    expect(daysInclusive("2026-10-01", "2026-10-14")).toBe(14);
    expect(daysInclusive("2026-10-31", "2026-10-31")).toBe(1);
    expect(() => daysInclusive("2026-10-14", "2026-10-01")).toThrow();
  });

  it("форматирует даты для интерфейса", () => {
    expect(formatDateRu("2026-10-31")).toBe("31 октября 2026");
    expect(formatDateShort("2026-10-01")).toBe("01.10.2026");
  });

  it("падает на некорректной дате", () => {
    expect(() => parseCalendarDate("2026-02-30")).toThrow(/YYYY-MM-DD/);
  });
});
