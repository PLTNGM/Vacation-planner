import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  getMockWorkflowSnapshot,
  resetMockWorkflowStore,
} from "@/features/manager-workflow";

import {
  createReturnTargetFromPeriod,
  type ReturnForRevisionResult,
  type ReturnForRevisionTarget,
} from "../model/revision";

import { ReturnForRevisionModal } from "./ReturnForRevisionModal";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const target: ReturnForRevisionTarget = {
  ...createReturnTargetFromPeriod({
    requestId: 101,
    groupId: 10,
    groupName: "Платёжный контур",
    employeeId: 1,
    employeeName: "Кузнецова Анна Ивановна",
    startDate: "2026-06-01",
    endDate: "2026-06-14",
    status: "pending",
    source: "approval",
    extraPeriods: [
      {
        id: "101-2",
        label: "12 июня 2026 — 12 июня 2026",
        startDate: "2026-06-12",
        endDate: "2026-06-12",
      },
    ],
  }),
};

function renderModal(options?: {
  mode?: "revision" | "cancel-approval";
  onClose?: () => void;
  onSubmitted?: (result: ReturnForRevisionResult) => void;
}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const mode = options?.mode ?? "revision";
  render(
    <QueryClientProvider client={client}>
      <ReturnForRevisionModal
        open
        target={target}
        mode={mode}
        onClose={options?.onClose ?? (() => undefined)}
        onSubmitted={options?.onSubmitted}
      />
    </QueryClientProvider>,
  );
}

describe("ReturnForRevisionModal (R5)", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    resetMockWorkflowStore();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("валидирует причину, комментарий и периоды и отправляет reject с выбранными периодами", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ ...target, id: 101, status: "rejected" }),
    );
    const onSubmitted = vi.fn<(result: ReturnForRevisionResult) => void>();
    const onClose = vi.fn();
    renderModal({ onSubmitted, onClose });

    const modal = screen.getByRole("dialog", { name: "Вернуть заявку на доработку" });

    // Без причины отправить нельзя
    await userEvent.click(within(modal).getByRole("button", { name: "Отправить" }));
    expect(within(modal).getByText("Укажите причину возврата заявки.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    // «Другая причина» требует комментарий
    await userEvent.click(within(modal).getByLabelText(/Другая причина/));
    await userEvent.click(within(modal).getByRole("button", { name: "Отправить" }));
    expect(
      within(modal).getByText("Для причины «Другая причина» комментарий обязателен."),
    ).toBeInTheDocument();

    // Нужно отметить хотя бы один период
    await userEvent.click(
      within(modal).getByRole("checkbox", {
        name: "Изменить период: 1 июня 2026 — 14 июня 2026",
      }),
    );
    await userEvent.click(
      within(modal).getByRole("checkbox", {
        name: "Изменить период: 12 июня 2026 — 12 июня 2026",
      }),
    );
    await userEvent.click(within(modal).getByRole("button", { name: "Отправить" }));
    expect(
      within(modal).getByText("Отметьте хотя бы один период, который нужно изменить."),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    // Выбираем причину-коллизию и один период
    await userEvent.click(within(modal).getByLabelText(/Коллизия взаимозаменяемости/));
    await userEvent.click(
      within(modal).getByRole("checkbox", {
        name: "Изменить период: 12 июня 2026 — 12 июня 2026",
      }),
    );
    await userEvent.type(
      within(modal).getByLabelText(/Комментарий/),
      "На эти даты не остаётся аналитиков",
    );
    await userEvent.click(within(modal).getByRole("button", { name: "Отправить" }));

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toContain("/api/v1/vacation-requests/101/reject");
    expect(init?.method).toBe("POST");
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    expect(String(body.comment)).toContain("Причина возврата: Коллизия взаимозаменяемости");
    expect(String(body.comment)).toContain("Периоды к изменению: 12 июня 2026 — 12 июня 2026");
    expect(String(body.comment)).not.toContain("1 июня 2026 — 14 июня 2026");
    expect(String(body.comment)).toContain("На эти даты не остаётся аналитиков");

    expect(onSubmitted).toHaveBeenCalledTimes(1);
    const result = onSubmitted.mock.calls[0]?.[0];
    expect(result).toMatchObject({
      requestId: 101,
      mode: "revision",
      status: "revision",
      reasonCode: "collision",
      reasonLabel: "Коллизия взаимозаменяемости",
      comment: "На эти даты не остаётся аналитиков",
    });
    expect(result?.periods.map((period) => period.id)).toEqual(["101-2"]);
    expect(result?.notificationStub).toContain("демо-заглушка");

    const snapshot = getMockWorkflowSnapshot();
    expect(snapshot.statusOverrides[101]).toBe("revision");
    expect(snapshot.messagesByRequest[101]?.[0]?.kind).toBe("revision");
    expect(snapshot.messagesByRequest[101]?.[0]?.text).toContain("Возврат на доработку");
    expect(
      snapshot.auditEvents.some(
        (event) => event.requestId === 101 && event.type === "returned",
      ),
    ).toBe(true);
  });

  it("в режиме отмены согласования требует обоснование и вызывает cancel API", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ ...target, id: 101, status: "cancelled" }),
    );
    const onSubmitted = vi.fn<(result: ReturnForRevisionResult) => void>();
    const onClose = vi.fn();
    renderModal({ mode: "cancel-approval", onSubmitted, onClose });

    const modal = screen.getByRole("dialog", { name: "Отменить согласование" });
    expect(within(modal).queryByText("Причина возврата")).not.toBeInTheDocument();
    expect(within(modal).getByText(/доступно администратору/)).toBeInTheDocument();

    await userEvent.click(within(modal).getByRole("button", { name: "Отменить согласование" }));
    expect(
      within(modal).getByText("Укажите обоснование отмены согласования."),
    ).toBeInTheDocument();

    const textarea = within(modal).getByLabelText(/Обоснование отмены согласования/);
    await userEvent.type(textarea, "да");
    await userEvent.click(within(modal).getByRole("button", { name: "Отменить согласование" }));
    expect(
      within(modal).getByText("Обоснование должно содержать не менее 3 символов."),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    await userEvent.clear(textarea);
    await userEvent.type(textarea, "Период согласован ошибочно");
    await userEvent.click(within(modal).getByRole("button", { name: "Отменить согласование" }));

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toContain("/api/v1/vacation-requests/101/cancel");
    expect(init?.method).toBe("POST");
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    expect(String(body.comment)).toContain("Отмена согласования");
    expect(String(body.comment)).toContain("Период согласован ошибочно");

    expect(onSubmitted.mock.calls[0]?.[0]).toMatchObject({
      mode: "cancel-approval",
      reasonLabel: "Отмена согласования",
      status: "revision",
    });

    const snapshot = getMockWorkflowSnapshot();
    expect(snapshot.statusOverrides[101]).toBe("revision");
    expect(
      snapshot.auditEvents.some(
        (event) => event.requestId === 101 && event.type === "approval_cancelled",
      ),
    ).toBe(true);
  });

  it("показывает ошибку API и не закрывает окно", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        { detail: "Заявка уже не может быть возвращена на доработку" },
        409,
      ),
    );
    const onClose = vi.fn();
    renderModal({ onClose });

    const modal = screen.getByRole("dialog", { name: "Вернуть заявку на доработку" });
    await userEvent.click(within(modal).getByLabelText(/Запретные даты/));
    await userEvent.click(within(modal).getByRole("button", { name: "Отправить" }));

    expect(
      await within(modal).findByText("Заявка уже не может быть возвращена на доработку"),
    ).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(getMockWorkflowSnapshot().statusOverrides[101]).toBeUndefined();
  });
});
