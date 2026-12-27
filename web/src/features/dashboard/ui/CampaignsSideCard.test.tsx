import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { CampaignResponse } from "@/shared/api/types";

import type { MonitoringSummary } from "../model/monitoring";
import { CampaignsSideCard } from "./CampaignsSideCard";

const campaign: CampaignResponse = {
  id: 12,
  year: 2026,
  status: "active",
  intake_start_date: "2025-10-05",
  intake_end_date: "2025-10-25",
  approval_start_date: "2025-11-01",
  approval_end_date: "2025-11-20",
  min_continuous_days: 14,
  max_periods: 3,
  responsible_account_id: 1,
  responsible_display_name: "Админ",
  active_employees_total: 4,
  active_groups_total: 2,
  filled_employees_count: 2,
  progress_percent: 50,
  published_at: "2025-09-20T10:00:00Z",
  completed_at: null,
  created_at: "2025-09-01T10:00:00Z",
  updated_at: "2025-09-20T10:00:00Z",
};

const summary: MonitoringSummary = {
  activeEmployeesTotal: 4,
  activeGroupsTotal: 2,
  pendingEmployeesCount: 1,
  pendingRequestsCount: 1,
  approvedEmployeesCount: 1,
  approvedRequestsCount: 1,
  rejectedEmployeesCount: 0,
  emptyEmployeesCount: 2,
  withoutActiveRequestsCount: 2,
  withoutActiveRequestsPercent: 50,
};

describe("CampaignsSideCard", () => {
  it("блокирует кнопку напоминания на время кулдауна и показывает подсказку", async () => {
    const onRemind = vi.fn();
    render(
      <CampaignsSideCard
        selectedYear={2026}
        campaigns={[campaign]}
        summary={summary}
        onCreate={vi.fn()}
        onSelect={vi.fn()}
        onRemind={onRemind}
        remindDisabled
        remindHint="Повторить можно через 23 ч"
      />,
    );

    const button = screen.getByRole("button", { name: /Напомнить 2 сотрудникам/ });
    expect(button).toBeDisabled();
    expect(screen.getByText("Повторить можно через 23 ч")).toBeInTheDocument();
    await userEvent.click(button);
    expect(onRemind).not.toHaveBeenCalled();
  });

  it("вызывает запуск рассылки, когда напоминание доступно", async () => {
    const onRemind = vi.fn();
    render(
      <CampaignsSideCard
        selectedYear={2026}
        campaigns={[campaign]}
        summary={summary}
        onCreate={vi.fn()}
        onSelect={vi.fn()}
        onRemind={onRemind}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: /Напомнить 2 сотрудникам/ }));
    expect(onRemind).toHaveBeenCalledTimes(1);
  });
});
