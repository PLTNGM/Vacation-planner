import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Button } from "./Button";

describe("Button", () => {
  it("по умолчанию не отправляет форму", () => {
    render(<Button>Сохранить</Button>);

    const button = screen.getByRole("button", { name: "Сохранить" });
    expect(button).toHaveAttribute("type", "button");
    expect(button).toHaveClass("bg-accent");
  });

  it("вызывает обработчик клика", async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Создать</Button>);

    await userEvent.click(screen.getByRole("button", { name: "Создать" }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("поддерживает вторичный вариант и блокировку", () => {
    render(
      <Button variant="secondary" disabled>
        Отмена
      </Button>,
    );

    const button = screen.getByRole("button", { name: "Отмена" });
    expect(button).toHaveClass("border-line");
    expect(button).toBeDisabled();
  });
});
