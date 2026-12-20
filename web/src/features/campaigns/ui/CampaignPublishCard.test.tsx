import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { CampaignPublishCard } from "./CampaignPublishCard";

describe("CampaignPublishCard", () => {
  it("отображает черновик с чек-листом публикации, причиной блокировки и кнопкой публикации", async () => {
    const onPublish = vi.fn();

    const { rerender } = render(
      <CampaignPublishCard
        status="draft"
        wishTo="31.10.2026"
        canPublish={false}
        blockingReasons={["Нет активных групп"]}
        onPublish={onPublish}
      />,
    );

    expect(screen.getByRole("heading", { name: "Публикация" })).toBeInTheDocument();
    expect(screen.getByText("Черновик")).toHaveClass("bg-accent-soft", "text-ink");
    expect(screen.getByText("31 октября 2026, 23:59")).toBeInTheDocument();
    expect(screen.getByText("Нет активных групп")).toHaveClass("text-danger");
    expect(screen.getByRole("button", { name: "Опубликовать кампанию" })).toBeDisabled();

    rerender(
      <CampaignPublishCard status="draft" wishTo="31.10.2026" canPublish onPublish={onPublish} />,
    );

    const publishButton = screen.getByRole("button", { name: "Опубликовать кампанию" });
    expect(publishButton).toBeEnabled();
    await userEvent.click(publishButton);
    expect(onPublish).toHaveBeenCalledTimes(1);
  });

  it("отображает карточку активной кампании со сроками и кнопкой завершения", async () => {
    const onComplete = vi.fn();

    render(
      <CampaignPublishCard
        status="active"
        wishTo="31.10.2026"
        approveTo="15.11.2026"
        onComplete={onComplete}
      />,
    );

    expect(screen.getByRole("heading", { name: "Управление кампанией" })).toBeInTheDocument();
    expect(screen.getByText("Активна")).toHaveClass("bg-accent", "text-ink");
    expect(screen.getByText("Дедлайн приёма")).toBeInTheDocument();
    expect(screen.getByText("31 октября 2026")).toBeInTheDocument();
    expect(screen.getByText("Окончание согласования")).toBeInTheDocument();
    expect(screen.getByText("15 ноября 2026")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Изменения параметров активной кампании требуют подтверждения и фиксируются в истории",
      ),
    ).toHaveClass("mt-3");

    await userEvent.click(screen.getByRole("button", { name: "Завершить кампанию" }));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("отображает карточку завершённой кампании в режиме только для чтения", () => {
    render(<CampaignPublishCard status="done" wishTo="31.10.2026" approveTo="15.11.2026" />);

    expect(screen.getByRole("heading", { name: "Завершённая кампания" })).toBeInTheDocument();
    expect(screen.getByText("Завершена")).toHaveClass("bg-surface-muted", "text-muted");
    expect(screen.getByText("Окончание приёма")).toBeInTheDocument();
    expect(screen.getByText("31 октября 2026")).toBeInTheDocument();
    expect(screen.getByText("Окончание согласования")).toBeInTheDocument();
    expect(screen.getByText("15 ноября 2026")).toBeInTheDocument();
    expect(
      screen.getByText("Редактирование и повторная публикация завершённой кампании недоступны"),
    ).toHaveClass("mt-auto", "pt-4");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
