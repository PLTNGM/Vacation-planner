import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ConfirmModal } from "./ConfirmModal";

describe("ConfirmModal", () => {
  it("вызывает onCancel при отмене и onConfirm при подтверждении", async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(
      <ConfirmModal
        open
        title="Удалить роль?"
        description="Действие нельзя отменить."
        confirmLabel="Удалить"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Удалить роль?")).toBeInTheDocument();
    expect(within(dialog).getByText("Действие нельзя отменить.")).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "Отмена" }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    await userEvent.click(within(dialog).getByRole("button", { name: "Удалить" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
