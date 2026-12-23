import { describe, expect, it } from "vitest";

import type {
  CollisionPreviewResponse,
  VacationRequestResponse,
} from "@/shared/api/types";

import {
  getRevisionConflictMessages,
  matchRevisionPeriods,
  resolveEmployeeRequests,
  validateEmployeeDraft,
  type EmployeeCampaignRules,
} from "./vacations";

const campaign: EmployeeCampaignRules = {
  year: 2026,
  status: "active",
  intake_start_date: "2025-10-01",
  intake_end_date: "2025-10-31",
  min_continuous_days: 14,
  max_periods: 3,
};

const balance = {
  employee_id: 10,
  employee_full_name: "Кузнецова Анна Ивановна",
  is_active: true,
  annual_vacation_days: 28,
  total_balance: 28,
  reserved_days: 0,
  available_balance: 28,
  used_days: 0,
  accrued_years: [2026],
};

const apiRequest: VacationRequestResponse = {
  id: 501,
  employee_id: 10,
  employee_full_name: "Кузнецова Анна Ивановна",
  planning_year: 2026,
  status: "revision",
  periods: [
    {
      id: 5010,
      start_date: "2026-06-01",
      end_date: "2026-06-14",
      calendar_days: 14,
      vacation_days: 14,
      excluded_holidays: 0,
      unverified_years: [],
      needs_revision: true,
      revision_note: "Выберите другие даты",
      sort_order: 0,
    },
  ],
  total_calendar_days: 14,
  total_vacation_days: 14,
  total_excluded_holidays: 0,
  unverified_years: [],
  comment: null,
  submitted_at: "2026-01-15T10:00:00Z",
  reviewer_id: 1,
  reviewer_full_name: "Вотинов Ярослав",
  reviewed_at: "2026-01-16T10:00:00Z",
  decision_comment: "Выберите другие даты",
  created_at: "2026-01-15T10:00:00Z",
  updated_at: "2026-01-16T10:00:00Z",
};

describe("employee-vacations model", () => {
  it("валидирует черновик по правилам кампании, дедлайну и балансу", () => {
    const empty = validateEmployeeDraft({
      periods: [],
      year: 2026,
      campaign,
      balance,
      today: "2025-10-10",
    });
    expect(empty.errors.map((error) => error.code)).toContain("empty");

    const overlap = validateEmployeeDraft({
      periods: [
        { id: "p1", startDate: "2026-06-01", endDate: "2026-06-14", vacationDays: 14 },
        { id: "p2", startDate: "2026-06-10", endDate: "2026-06-20", vacationDays: 11 },
      ],
      year: 2026,
      campaign,
      balance,
      today: "2025-10-10",
    });
    expect(overlap.errors.map((error) => error.code)).toContain("overlap");

    const rules = validateEmployeeDraft({
      periods: [
        { id: "p1", startDate: "2026-06-01", endDate: "2026-06-10", vacationDays: 10 },
        { id: "p2", startDate: "2026-07-01", endDate: "2026-07-10", vacationDays: 10 },
        { id: "p3", startDate: "2026-08-01", endDate: "2026-08-10", vacationDays: 10 },
        { id: "p4", startDate: "2026-09-01", endDate: "2026-09-05", vacationDays: 1 },
      ],
      year: 2026,
      campaign,
      balance,
      today: "2025-10-10",
    });
    expect(rules.errors.map((error) => error.code)).toEqual(
      expect.arrayContaining(["max_periods", "min_continuous_days", "balance_exceeded"]),
    );

    const expired = validateEmployeeDraft({
      periods: [{ id: "p1", startDate: "2026-06-01", endDate: "2026-06-14", vacationDays: 14 }],
      year: 2026,
      campaign,
      balance,
      today: "2025-11-01",
      unverifiedYears: [2026],
    });
    expect(expired.errors.map((error) => error.code)).toContain("deadline");
    expect(expired.warnings[0]).toContain("предварительный");

    const done = validateEmployeeDraft({
      periods: [{ id: "p1", startDate: "2026-06-01", endDate: "2026-06-14", vacationDays: 14 }],
      year: 2026,
      campaign: { ...campaign, status: "done" },
      balance,
      today: "2025-10-10",
    });
    expect(done.errors.map((error) => error.code)).toContain("campaign_done");
  });

  it("строит представление заявки и замечания доработки напрямую из API", () => {
    const views = resolveEmployeeRequests({
      apiRequests: [apiRequest],
      employeeId: 10,
      year: 2026,
    });
    expect(views).toHaveLength(1);
    const apiView = views[0];
    expect(apiView?.status).toBe("revision");
    expect(apiView?.revisionNotice?.comment).toBe("Выберите другие даты");
    expect(apiView?.revisionNotice?.authorName).toBe("Вотинов Ярослав");
    expect(apiView?.revisionNotice?.periods.map((period) => period.id)).toEqual(["5010"]);
    expect(matchRevisionPeriods(apiView?.periods ?? [], apiView?.revisionNotice ?? null)).toEqual(
      new Set(["5010"]),
    );
  });

  it("формирует причины конфликтов из preview-collisions", () => {
    const preview: CollisionPreviewResponse = {
      would_block_approve: true,
      collisions: [
        {
          control_group_id: 1,
          control_group_name: "Платёжный контур",
          role_id: 1,
          role_name: "Аналитик",
          role_color: "#2D6BFF",
          kind: "collision",
          severity: "confirmed",
          start_date: "2026-06-01",
          end_date: "2026-06-05",
          working_days_count: 5,
          active_role_members_count: 2,
          participants: [],
        },
      ],
      compliance_by_year: [
        {
          employee_id: 10,
          full_name: "Кузнецова Анна Ивановна",
          is_active: true,
          year: 2026,
          annual_vacation_days: 28,
          planned_vacation_days_in_year: 5,
          has_violations: true,
          checks: [
            {
              code: "tk_125_min_14_days",
              status: "violation",
              severity: "warning",
              message: "Не хватает непрерывной части 14 дней",
              details: {},
            },
          ],
        },
      ],
    };
    const info = getRevisionConflictMessages("p1", preview);
    expect(info.hasBlocking).toBe(true);
    expect(info.hasConfirmedCollision).toBe(true);
    expect(info.messages).toEqual([
      "На эти даты в роли «Аналитик» не остаётся доступных сотрудников.",
      "Не хватает непрерывной части 14 дней",
    ]);
  });
});
