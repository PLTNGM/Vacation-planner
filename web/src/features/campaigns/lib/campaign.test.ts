import { describe, expect, it } from "vitest";

import type { CampaignDetailResponse } from "@/shared/api/types";

import {
  buildCampaignUpdatePayload,
  campaignToDraft,
  createInitialCampaignDraft,
  displayToIsoDate,
  formatDateTimeRu,
  formatLongDate,
  formatRange,
  formatShortDateFromIso,
  getInitials,
  inclusiveDays,
  isoToDisplayDate,
  parsePositiveCampaignId,
  validateCampaignDates,
  validateCampaignForm,
} from "./campaign";

describe("features/campaigns lib/campaign", () => {
  it("преобразует даты между ISO YYYY-MM-DD и форматом ДД.ММ.ГГГГ без сдвига пояса", () => {
    expect(isoToDisplayDate("2026-10-01")).toBe("01.10.2026");
    expect(isoToDisplayDate("2027-01-09")).toBe("09.01.2027");
    expect(isoToDisplayDate("2026-02-30")).toBe("");
    expect(isoToDisplayDate("invalid")).toBe("");

    expect(displayToIsoDate("01.10.2026")).toBe("2026-10-01");
    expect(displayToIsoDate("29.02.2024")).toBe("2024-02-29");
    expect(displayToIsoDate("29.02.2026")).toBeNull();
    expect(displayToIsoDate("31.04.2026")).toBeNull();
    expect(displayToIsoDate("99.99.2026")).toBeNull();
  });

  it("вычисляет длительность диапазона и форматирует даты и интервалы", () => {
    expect(inclusiveDays("01.10.2026", "31.10.2026")).toBe(31);
    expect(inclusiveDays("2026-11-01", "2026-11-15")).toBe(15);
    expect(inclusiveDays("15.11.2026", "01.11.2026")).toBeNull();

    expect(formatLongDate("31.10.2026")).toBe("31 октября 2026");
    expect(formatLongDate("2026-11-15")).toBe("15 ноября 2026");
    expect(formatLongDate("2026-02-30")).toBe("2026-02-30");
    expect(formatLongDate("")).toBe("—");

    expect(parsePositiveCampaignId("12")).toBe(12);
    expect(parsePositiveCampaignId("1")).toBe(1);
    expect(parsePositiveCampaignId("0")).toBeUndefined();
    expect(parsePositiveCampaignId("-3")).toBeUndefined();
    expect(parsePositiveCampaignId("1.5")).toBeUndefined();
    expect(parsePositiveCampaignId("12abc")).toBeUndefined();
    expect(parsePositiveCampaignId("invalid")).toBeUndefined();
    expect(parsePositiveCampaignId("")).toBeUndefined();
    expect(parsePositiveCampaignId(undefined)).toBeUndefined();

    expect(formatRange("01.10.2026", "31.10.2026")).toBe("01.10 — 31.10.2026");
    expect(formatRange("2026-10-01", "2026-10-31")).toBe("01.10 — 31.10.2026");
    expect(formatRange("25.12.2026", "10.01.2027")).toBe("25.12.2026 — 10.01.2027");

    expect(formatShortDateFromIso("2026-09-15T14:20:00Z")).toBe("15.09.2026");
    expect(formatDateTimeRu("2026-09-15T14:20:00Z")).toContain("2026");
  });

  it("проверяет даты, год и правила ТК РФ / ЛНД по контракту бэкенда", () => {
    const valid = {
      year: "2027",
      wishFrom: "01.10.2026",
      wishTo: "31.10.2026",
      approveFrom: "01.11.2026",
      approveTo: "15.11.2026",
      minContinuous: "14",
      maxPeriods: "3",
      responsibleAccountId: "1",
    };
    expect(validateCampaignDates(valid)).toEqual({});
    expect(validateCampaignForm(valid)).toEqual({});

    // approval_end.year > year
    expect(
      validateCampaignForm({
        ...valid,
        year: "2026",
        approveFrom: "01.01.2027",
        approveTo: "15.01.2027",
      }),
    ).toMatchObject({
      approveTo: "Год окончания согласования не может превышать год кампании планирования",
    });

    // intake_end < intake_start
    expect(
      validateCampaignDates({
        ...valid,
        wishFrom: "20.10.2026",
        wishTo: "10.10.2026",
      }),
    ).toMatchObject({
      wishTo: "Дата окончания приёма не может быть раньше начала",
    });

    // approval_start < intake_end
    expect(
      validateCampaignDates({
        ...valid,
        wishTo: "31.10.2026",
        approveFrom: "30.10.2026",
      }),
    ).toMatchObject({
      approveTo: "Согласование не может начинаться раньше окончания приёма",
    });

    // year, minContinuous (1..366), maxPeriods (1..50)
    expect(
      validateCampaignForm({
        ...valid,
        year: "1899",
        minContinuous: "367",
        maxPeriods: "51",
      }),
    ).toMatchObject({
      year: "Укажите год от 1900 до 2100",
      minContinuous: "Укажите число дней от 1 до 366",
      maxPeriods: "Укажите число заявок от 1 до 50",
    });
  });

  it("строит форму из кампании API и вычисляет diff-пейлоад для PATCH", () => {
    const campaign: CampaignDetailResponse = {
      id: 12,
      year: 2027,
      status: "active",
      intake_start_date: "2026-10-01",
      intake_end_date: "2026-10-31",
      approval_start_date: "2026-11-01",
      approval_end_date: "2026-11-15",
      min_continuous_days: 14,
      max_periods: 3,
      responsible_account_id: 5,
      responsible_display_name: "Иванов Иван",
      active_employees_total: 40,
      active_groups_total: 4,
      filled_employees_count: 10,
      progress_percent: 25,
      published_at: "2026-09-20T10:00:00Z",
      completed_at: null,
      created_at: "2026-09-15T10:00:00Z",
      updated_at: "2026-09-20T10:00:00Z",
      events: [],
    };

    const draft = campaignToDraft(campaign);
    expect(draft).toEqual({
      year: "2027",
      wishFrom: "01.10.2026",
      wishTo: "31.10.2026",
      approveFrom: "01.11.2026",
      approveTo: "15.11.2026",
      minContinuous: "14",
      maxPeriods: "3",
      responsibleAccountId: "5",
    });

    expect(buildCampaignUpdatePayload(campaign, draft)).toEqual({});
    expect(
      buildCampaignUpdatePayload(campaign, {
        ...draft,
        wishTo: "05.11.2026",
        approveFrom: "06.11.2026",
        minContinuous: "10",
      }),
    ).toEqual({
      intake_end_date: "2026-11-05",
      approval_start_date: "2026-11-06",
      min_continuous_days: 10,
    });

    const initial = createInitialCampaignDraft(2027, 7);
    expect(initial).toEqual({
      year: "2027",
      wishFrom: "",
      wishTo: "",
      approveFrom: "",
      approveTo: "",
      minContinuous: "14",
      maxPeriods: "3",
      responsibleAccountId: "7",
    });

    expect(getInitials("Кузнецова Анна Ивановна")).toBe("КА");
    expect(getInitials("admin@vacation.local")).toBe("AD");
    expect(getInitials("")).toBe("—");
  });
});
