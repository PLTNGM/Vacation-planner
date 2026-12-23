import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RequestChangeModal, type ChangeRequestTarget } from "./RequestChangeModal";

const target: ChangeRequestTarget = {
  groupId: 10,
  groupName: "Платёжный контур",
  roleId: 1,
  roleName: "Аналитик",
  dateFrom: "2026-06-01",
  dateTo: "2026-06-14",
  source: "collision",
  recipients: [
    {
      employeeId: 1,
      fullName: "Кузнецова Анна Ивановна",
      requestId: 101,
      requestStatus: "approved",
      periodId: 1011,
    },
    {
      employeeId: 2,
      fullName: "Соколов Дмитрий",
      requestId: 102,
      requestStatus: "pending",
      periodId: 1021,
    },
  ],
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderModal(props: Partial<Parameters<typeof RequestChangeModal>[0]> = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  return render(
    <QueryClientProvider client={client}>
      <RequestChangeModal
        open
        target={target}
        onClose={props.onClose ?? vi.fn()}
        onSent={props.onSent}
      />
    </QueryClientProvider>,
  );
}

describe("RequestChangeModal", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (/\/api\/v1\/vacation-requests\/\d+\/return$/.test(url.pathname)) {
        const match = /\/vacation-requests\/(\d+)\/return$/.exec(url.pathname);
        return Promise.resolve(
          jsonResponse({
            id: Number(match?.[1] ?? 101),
            status: "revision",
            periods: [],
          }),
        );
      }
      if (/\/api\/v1\/vacation-requests\/\d+\/messages$/.test(url.pathname)) {
        return Promise.resolve(
          jsonResponse(
            {
              id: 1,
              request_id: 101,
              period_id: null,
              author_account_id: 1,
              author_name: "Руководитель",
              author_role: "manager",
              kind: "message",
              reason: null,
              text: "ok",
              created_at: "2026-02-01T10:00:00Z",
            },
            201,
          ),
        );
      }
      return Promise.resolve(jsonResponse({ created: 1, updated: 0, skipped: 0, items: [] }));
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("показывает даты, получателей, шаблон и предпросмотр; не отправляет пустое сообщение", async () => {
    renderModal();

    const dialog = screen.getByRole("dialog", { name: "Запросить изменение" });
    expect(
      within(dialog).getAllByText("1 июня 2026 — 14 июня 2026").length,
    ).toBeGreaterThan(0);
    expect(within(dialog).getByText("Роль: Аналитик")).toBeInTheDocument();

    const anna = within(dialog).getByRole("checkbox", {
      name: "Кузнецова Анна Ивановна",
    });
    const dmitry = within(dialog).getByRole("checkbox", { name: "Соколов Дмитрий" });
    expect(anna).toBeChecked();
    expect(dmitry).toBeChecked();

    const preview = within(dialog).getByRole("region", { name: "Предпросмотр сообщения" });
    expect(within(preview).getByText(/Кузнецова Анна Ивановна, Соколов Дмитрий/)).toBeInTheDocument();
    expect(
      within(preview).getByText(/Просим изменить период отпуска 1 июня 2026 — 14 июня 2026/),
    ).toBeInTheDocument();

    const textarea = within(dialog).getByRole("textbox", { name: "Комментарий" });
    await userEvent.clear(textarea);
    expect(within(dialog).getByRole("button", { name: "Отправить" })).toBeDisabled();
    expect(within(dialog).getByText("Сообщение не может быть пустым.")).toBeInTheDocument();

    await userEvent.type(textarea, "Свой текст");
    expect(within(dialog).getByRole("button", { name: "Отправить" })).toBeEnabled();
  });

  it("переключает шаблон и позволяет отправить сообщение выбранным получателям", async () => {
    const onSent = vi.fn();
    const onClose = vi.fn();
    renderModal({ onSent, onClose });

    const dialog = screen.getByRole("dialog", { name: "Запросить изменение" });
    const templateSelect = within(dialog).getByRole("combobox", { name: "Шаблон сообщения" });
    await userEvent.selectOptions(templateSelect, "substitute");
    const textarea = within(dialog).getByRole("textbox", { name: "Комментарий" });
    expect((textarea as HTMLTextAreaElement).value).toContain("Просим согласовать замену");

    await userEvent.click(within(dialog).getByRole("checkbox", { name: "Соколов Дмитрий" }));
    expect(
      within(dialog).getByRole("button", { name: "Отправить" }),
    ).toBeEnabled();

    await userEvent.click(within(dialog).getByRole("button", { name: "Отправить" }));

    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1));
    expect(onClose).toHaveBeenCalledTimes(1);
    const notificationCall = fetchMock.mock.calls.find(
      ([input]) =>
        new URL(String(input), "http://localhost").pathname === "/api/v1/notifications/collisions",
    );
    expect(notificationCall).toBeDefined();
    expect(notificationCall?.[1]?.method).toBe("POST");
    const payload = JSON.parse(String(notificationCall?.[1]?.body)) as Record<string, unknown>;
    expect(payload).toMatchObject({
      control_group_id: 10,
      role_id: 1,
      date_from: "2026-06-01",
      date_to: "2026-06-14",
      recipient_employee_ids: [1],
    });
    expect(String(payload.message)).toContain("Просим согласовать замену");

    const returnCall = fetchMock.mock.calls.find(
      ([input]) =>
        new URL(String(input), "http://localhost").pathname ===
        "/api/v1/vacation-requests/101/return",
    );
    expect(returnCall).toBeDefined();
    expect(returnCall?.[1]?.method).toBe("POST");
    const returnPayload = JSON.parse(String(returnCall?.[1]?.body)) as Record<string, unknown>;
    expect(returnPayload).toMatchObject({
      reason: "collision",
      period_ids: [1011],
    });
    expect(String(returnPayload.comment)).toContain("Просим согласовать замену");
    const messageCall = fetchMock.mock.calls.find(
      ([input]) =>
        new URL(String(input), "http://localhost").pathname ===
        "/api/v1/vacation-requests/101/messages",
    );
    expect(messageCall).toBeUndefined();
    expect(within(dialog).getByText(/\d+ \/ 800/)).toBeInTheDocument();
  });

  it("переводит pending-заявку в «На доработке» при source='vacation' без dispatch коллизий", async () => {
    const onSent = vi.fn();
    const onClose = vi.fn();
    const vacationTarget: ChangeRequestTarget = {
      ...target,
      source: "vacation",
      recipients: [target.recipients[1]],
    };
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <RequestChangeModal open target={vacationTarget} onClose={onClose} onSent={onSent} />
      </QueryClientProvider>,
    );

    const dialog = screen.getByRole("dialog", { name: "Запросить изменение" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Отправить" }));

    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1));
    expect(onClose).toHaveBeenCalledTimes(1);
    const notificationCall = fetchMock.mock.calls.find(
      ([input]) =>
        new URL(String(input), "http://localhost").pathname === "/api/v1/notifications/collisions",
    );
    expect(notificationCall).toBeUndefined();
    const returnCall = fetchMock.mock.calls.find(
      ([input]) =>
        new URL(String(input), "http://localhost").pathname ===
        "/api/v1/vacation-requests/102/return",
    );
    expect(returnCall).toBeDefined();
    const returnPayload = JSON.parse(String(returnCall?.[1]?.body)) as Record<string, unknown>;
    expect(returnPayload).toMatchObject({ reason: "collision", period_ids: [1021] });
  });

  it("в режиме сообщения пишет в ленту заявки, не меняя статус", async () => {
    const onSent = vi.fn();
    const onClose = vi.fn();
    const vacationTarget: ChangeRequestTarget = {
      ...target,
      source: "vacation",
      recipients: [target.recipients[0]],
    };
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <RequestChangeModal
          open
          mode="message"
          target={vacationTarget}
          onClose={onClose}
          onSent={onSent}
        />
      </QueryClientProvider>,
    );

    const dialog = screen.getByRole("dialog", { name: "Написать сотруднику" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Отправить" }));

    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1));
    expect(onClose).toHaveBeenCalledTimes(1);
    const notificationCall = fetchMock.mock.calls.find(
      ([input]) =>
        new URL(String(input), "http://localhost").pathname === "/api/v1/notifications/collisions",
    );
    expect(notificationCall).toBeUndefined();
    const returnCall = fetchMock.mock.calls.find(
      ([input]) =>
        new URL(String(input), "http://localhost").pathname ===
        "/api/v1/vacation-requests/101/return",
    );
    expect(returnCall).toBeUndefined();
    const messageCall = fetchMock.mock.calls.find(
      ([input]) =>
        new URL(String(input), "http://localhost").pathname ===
        "/api/v1/vacation-requests/101/messages",
    );
    expect(messageCall).toBeDefined();
    expect(messageCall?.[1]?.method).toBe("POST");
  });

  it("показывает ошибку API, если отправить сообщение не удалось", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(jsonResponse({ detail: "Нельзя отправлять за прошедший период" }, 409)),
    );
    const onClose = vi.fn();
    renderModal({ onClose });

    const dialog = screen.getByRole("dialog", { name: "Запросить изменение" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Отправить" }));

    expect(
      await within(dialog).findByText("Нельзя отправлять за прошедший период"),
    ).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
