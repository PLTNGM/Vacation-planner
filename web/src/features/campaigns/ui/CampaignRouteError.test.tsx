import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "@/shared/api/errors";

import { CampaignRouteError } from "./CampaignRouteError";

describe("CampaignRouteError", () => {
  it("рендерит состояние некорректного идентификатора", async () => {
    const onBackToList = vi.fn();
    render(<CampaignRouteError kind="invalidId" onBackToList={onBackToList} />);

    expect(screen.getByText("Кампания не найдена")).toBeInTheDocument();
    expect(screen.getByText("Некорректный идентификатор кампании.")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "К списку кампаний" }));
    expect(onBackToList).toHaveBeenCalledTimes(1);
  });

  it("рендерит состояние 404 (notFound) при ApiError(404) и явном kind='notFound'", async () => {
    const onBackToList = vi.fn();
    const { rerender } = render(
      <CampaignRouteError
        kind="error"
        error={new ApiError(404, "Не найдена")}
        notFoundDescription="Возможно, черновик был удалён или кампания не существует."
        onBackToList={onBackToList}
      />,
    );

    expect(screen.getByText("Кампания не найдена")).toBeInTheDocument();
    expect(
      screen.getByText("Возможно, черновик был удалён или кампания не существует."),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "К списку кампаний" }));
    expect(onBackToList).toHaveBeenCalledTimes(1);

    rerender(<CampaignRouteError kind="notFound" onBackToList={onBackToList} />);
    expect(
      screen.getByText("Возможно, кампания была удалена или не существует."),
    ).toBeInTheDocument();
  });

  it("рендерит ошибку загрузки с кнопкой «Повторить»", async () => {
    const onRetry = vi.fn();
    render(
      <CampaignRouteError
        kind="error"
        error={new ApiError(500, "Сервис временно недоступен")}
        errorTitle="Не удалось загрузить предпросмотр"
        onBackToList={vi.fn()}
        onRetry={onRetry}
      />,
    );

    expect(screen.getByText("Не удалось загрузить предпросмотр")).toBeInTheDocument();
    expect(screen.getByText("Сервис временно недоступен")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Повторить" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
