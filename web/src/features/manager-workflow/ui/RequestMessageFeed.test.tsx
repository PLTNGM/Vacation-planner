import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { VacationRequestMessageResponse } from "@/shared/api/types";

import { RequestMessageFeed } from "./RequestMessageFeed";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderFeed(requestIds: readonly number[]) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <RequestMessageFeed requestIds={requestIds} />
    </QueryClientProvider>,
  );
}

describe("RequestMessageFeed", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("не показывает ленту, если по заявке нет сообщений", async () => {
    fetchMock.mockResolvedValue(jsonResponse([]));
    renderFeed([101]);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("region", { name: "Сообщения по заявке" })).not.toBeInTheDocument();
  });

  it("загружает и показывает автора, время, метку возврата и текст из API", async () => {
    const messages: VacationRequestMessageResponse[] = [
      {
        id: 1,
        request_id: 101,
        period_id: 501,
        author_account_id: 7,
        author_name: "Руководитель Петров",
        author_role: "manager",
        kind: "revision",
        reason: "collision",
        text: "Перенесите отпуск на другую неделю",
        created_at: "2026-02-01T10:00:00Z",
      },
      {
        id: 2,
        request_id: 101,
        period_id: null,
        author_account_id: 1,
        author_name: "Администратор системы",
        author_role: "admin",
        kind: "message",
        reason: null,
        text: "Уточнение от администратора",
        created_at: "2026-02-01T11:00:00Z",
      },
    ];
    fetchMock.mockResolvedValue(jsonResponse(messages));

    renderFeed([101]);

    const region = await screen.findByRole("region", { name: "Сообщения по заявке" });
    expect(within(region).getByText("Руководитель Петров")).toBeInTheDocument();
    expect(within(region).getByText("Возврат на доработку")).toBeInTheDocument();
    expect(
      within(region).getByText("Перенесите отпуск на другую неделю"),
    ).toBeInTheDocument();
    expect(within(region).getByText("Администратор системы")).toBeInTheDocument();
    expect(within(region).getByText("Уточнение от администратора")).toBeInTheDocument();
    expect(within(region).queryByText("Демо · request_messages")).not.toBeInTheDocument();
  });
});
