import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ActiveCampaignEditModal } from "./ActiveCampaignEditModal";

describe("ActiveCampaignEditModal", () => {
  it("передаёт введённый комментарий в onConfirm и блокирует кнопки при isLoading", async () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();

    const { rerender } = render(
      <ActiveCampaignEditModal year={2026} isLoading={false} onClose={onClose} onConfirm={onConfirm} />,
    );

    expect(screen.getByText("Подтвердите изменение активной кампании")).toBeInTheDocument();
    expect(
      screen.getByText("Кампания за 2026 год уже активна. Изменения зафиксируются в истории."),
    ).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/Комментарий/i), "Продлён приём");
    await userEvent.click(screen.getByRole("button", { name: "Подтвердить изменения" }));

    expect(onConfirm).toHaveBeenCalledWith("Продлён приём");

    rerender(<ActiveCampaignEditModal year={2026} isLoading onClose={onClose} onConfirm={onConfirm} />);
    expect(screen.getByRole("button", { name: "Отмена" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Сохранение..." })).toBeDisabled();
  });
});
