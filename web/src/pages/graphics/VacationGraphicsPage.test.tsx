import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/app/providers/ToastProvider";
import { YearProvider } from "@/app/providers/YearProvider";

import { VacationGraphicsPage } from "./VacationGraphicsPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeCompliance(employeeId: number, fullName: string) {
  return {
    employee_id: employeeId,
    full_name: fullName,
    is_active: true,
    year: 2026,
    annual_vacation_days: 28,
    planned_vacation_days_in_year: 14,
    has_violations: false,
    checks: [],
  };
}

const groups = [
  {
    id: 10,
    name: "Платёжный контур",
    description: null,
    is_active: true,
    active_members_count: 2,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 11,
    name: "Финансовый учёт",
    description: null,
    is_active: true,
    active_members_count: 1,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const ganttGroup10 = {
  control_group_id: 10,
  control_group_name: "Платёжный контур",
  is_active: true,
  year: 2026,
  statuses: ["approved", "pending"],
  members: [
    {
      employee_id: 1,
      full_name: "Кузнецова Анна Ивановна",
      is_active: true,
      primary_color: "#2D6BFF",
      roles: [{ id: 1, name: "Аналитик", color: "#2D6BFF" }],
      vacations: [
        {
          request_id: 101,
          period_id: 1011,
          start_date: "2026-06-01",
          end_date: "2026-06-14",
          display_start_date: "2026-06-01",
          display_end_date: "2026-06-14",
          status: "approved",
          calendar_days: 14,
          vacation_days: 14,
          excluded_holidays: 0,
          working_days: 10,
          unverified_years: [],
        },
      ],
      compliance: makeCompliance(1, "Кузнецова Анна Ивановна"),
    },
    {
      employee_id: 2,
      full_name: "Соколов Дмитрий",
      is_active: true,
      primary_color: "#C9A227",
      roles: [{ id: 2, name: "Программист", color: "#C9A227" }],
      vacations: [
        {
          request_id: 103,
          period_id: 1031,
          start_date: "2026-07-06",
          end_date: "2026-07-19",
          display_start_date: "2026-07-06",
          display_end_date: "2026-07-19",
          status: "pending",
          calendar_days: 14,
          vacation_days: 14,
          excluded_holidays: 0,
          working_days: 10,
          unverified_years: [],
        },
      ],
      compliance: makeCompliance(2, "Соколов Дмитрий"),
    },
  ],
  collisions: [],
};

const ganttGroup11 = {
  control_group_id: 11,
  control_group_name: "Финансовый учёт",
  is_active: true,
  year: 2026,
  statuses: ["approved"],
  members: [
    {
      employee_id: 3,
      full_name: "Морозова Елена",
      is_active: true,
      primary_color: "#8A8478",
      roles: [{ id: 3, name: "Техпис", color: "#8A8478" }],
      vacations: [],
      compliance: makeCompliance(3, "Морозова Елена"),
    },
  ],
  collisions: [],
};

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="pathname">{location.pathname}</div>;
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <MemoryRouter initialEntries={["/admin/graphics"]}>
      <QueryClientProvider client={client}>
        <YearProvider defaultYear={2026} enabled={false}>
          <ToastProvider>
            <LocationProbe />
            <Routes>
              <Route path="/admin/graphics" element={<VacationGraphicsPage />} />
              <Route path="/dashboard" element={<div>Дашборд</div>} />
            </Routes>
          </ToastProvider>
        </YearProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe("VacationGraphicsPage", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/control-groups") {
        return Promise.resolve(
          jsonResponse({ items: groups, total: groups.length, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/calendar") {
        return Promise.resolve(
          jsonResponse({
            years: [],
            days: [
              {
                day_date: "2026-06-12",
                day_type: "holiday",
                title: "День России",
                transferred_from: null,
                source: "manual",
                note: null,
                created_at: "2026-01-01T00:00:00Z",
                updated_at: "2026-01-01T00:00:00Z",
              },
            ],
          }),
        );
      }
      if (url.pathname === "/api/v1/control-groups/10/gantt") {
        return Promise.resolve(jsonResponse(ganttGroup10));
      }
      if (url.pathname === "/api/v1/control-groups/11/gantt") {
        return Promise.resolve(jsonResponse(ganttGroup11));
      }
      throw new Error(`Unexpected request: ${url.pathname}${url.search}`);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("показывает Гант, множественный фильтр групп, поиск сотрудников и действия периода", async () => {
    renderPage();

    expect(screen.getByRole("heading", { name: "Графики отпусков" })).toBeInTheDocument();
    const ganttRegion = await screen.findByRole("region", { name: "Диаграмма Ганта" });

    await waitFor(() => {
      expect(within(ganttRegion).getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
      expect(within(ganttRegion).getByText("Морозова Елена")).toBeInTheDocument();
    });

    // Множественный выбор групп с поиском и «Выбрать все»
    await userEvent.click(
      within(ganttRegion).getByRole("button", { name: "Контрольные группы" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Фильтр по контрольным группам" });
    const financeCheckbox = within(dialog).getByRole("checkbox", {
      name: "Финансовый учёт",
    });
    expect(financeCheckbox).toBeChecked();
    await userEvent.click(financeCheckbox);

    await waitFor(() => {
      expect(within(ganttRegion).queryByText("Морозова Елена")).not.toBeInTheDocument();
    });
    expect(within(ganttRegion).getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "Выбрать все" }));
    await userEvent.click(
      within(ganttRegion).getByRole("button", { name: "Контрольные группы" }),
    );

    // Поиск сотрудника
    const searchInput = within(ganttRegion).getByRole("searchbox", {
      name: "Поиск сотрудников",
    });
    await userEvent.type(searchInput, "Соколов");
    await waitFor(() => {
      expect(within(ganttRegion).queryByText("Кузнецова Анна Ивановна")).not.toBeInTheDocument();
    });
    expect(within(ganttRegion).getByText("Соколов Дмитрий")).toBeInTheDocument();

    // Действия из боковой панели периода
    await userEvent.click(
      within(ganttRegion).getByRole("button", {
        name: /Соколов Дмитрий: 6 июля 2026 — 19 июля 2026/,
      }),
    );
    const detailsPanel = screen.getByRole("complementary", { name: "Детали диаграммы" });
    const messageButton = within(detailsPanel).getByRole("button", {
      name: "Написать сотруднику",
    });
    const returnButton = within(detailsPanel).getByRole("button", {
      name: "Вернуть на доработку",
    });
    const requestChangeButton = within(detailsPanel).getByRole("button", {
      name: "Запросить изменение",
    });
    expect(messageButton).toBeEnabled();
    expect(returnButton).toBeEnabled();
    expect(requestChangeButton).toBeEnabled();

    await userEvent.click(messageButton);
    const modal = await screen.findByRole("dialog", { name: "Написать сотруднику" });
    expect(
      within(modal).getAllByText("6 июля 2026 — 19 июля 2026").length,
    ).toBeGreaterThan(0);
    await userEvent.click(within(modal).getByRole("button", { name: "Отмена" }));

    await userEvent.click(returnButton);
    expect(
      await screen.findByRole("dialog", { name: "Вернуть заявку на доработку" }),
    ).toBeInTheDocument();
  });

  it("возвращает период на доработку через return API с причиной и period_ids (R5)", async () => {
    const returnBodies: Record<string, unknown>[] = [];
    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      if (
        url.pathname === "/api/v1/vacation-requests/103/return" &&
        init?.method === "POST"
      ) {
        returnBodies.push(JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>);
        return Promise.resolve(
          jsonResponse({
            ...ganttGroup10.members[1].vacations[0],
            id: 103,
            employee_id: 2,
            employee_full_name: "Соколов Дмитрий",
            status: "revision",
          }),
        );
      }
      if (/^\/api\/v1\/vacation-requests\/\d+\/messages$/.test(url.pathname)) {
        return Promise.resolve(jsonResponse([]));
      }
      if (url.pathname === "/api/v1/control-groups") {
        return Promise.resolve(
          jsonResponse({ items: groups, total: groups.length, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/calendar") {
        return Promise.resolve(jsonResponse({ years: [], days: [] }));
      }
      if (url.pathname === "/api/v1/control-groups/10/gantt") {
        return Promise.resolve(jsonResponse(ganttGroup10));
      }
      if (url.pathname === "/api/v1/control-groups/11/gantt") {
        return Promise.resolve(jsonResponse(ganttGroup11));
      }
      throw new Error(`Unexpected request: ${url.pathname}${url.search}`);
    });

    renderPage();

    const ganttRegion = await screen.findByRole("region", { name: "Диаграмма Ганта" });
    await waitFor(() => {
      expect(within(ganttRegion).getByText("Соколов Дмитрий")).toBeInTheDocument();
    });

    await userEvent.click(
      within(ganttRegion).getByRole("button", {
        name: /Соколов Дмитрий: 6 июля 2026 — 19 июля 2026/,
      }),
    );
    const detailsPanel = screen.getByRole("complementary", { name: "Детали диаграммы" });
    await userEvent.click(
      within(detailsPanel).getByRole("button", { name: "Вернуть на доработку" }),
    );

    const modal = await screen.findByRole("dialog", { name: "Вернуть заявку на доработку" });

    // Без причины отправить нельзя
    await userEvent.click(within(modal).getByRole("button", { name: "Отправить" }));
    expect(
      within(modal).getByText("Укажите причину возврата заявки."),
    ).toBeInTheDocument();
    expect(returnBodies).toHaveLength(0);

    await userEvent.click(within(modal).getByLabelText(/Коллизия взаимозаменяемости/));
    await userEvent.type(
      within(modal).getByLabelText(/Комментарий/),
      "Выберите другие даты или согласуйте замену",
    );
    await userEvent.click(within(modal).getByRole("button", { name: "Отправить" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Вернуть заявку на доработку" })).not.toBeInTheDocument();
    });

    expect(returnBodies).toHaveLength(1);
    expect(returnBodies[0]).toEqual({
      reason: "collision",
      period_ids: [1031],
      comment: "Выберите другие даты или согласуйте замену",
    });

    expect(await screen.findByText("Заявка возвращена на доработку")).toBeInTheDocument();
  });

  it("переводит заявку в «На доработке» через return API и сохраняет сообщение в request_messages", async () => {
    const messages: Record<string, unknown>[] = [];
    const returnBodies: Record<string, unknown>[] = [];
    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/notifications/collisions" && init?.method === "POST") {
        return Promise.resolve(
          jsonResponse({
            created: 1,
            updated: 0,
            skipped: 0,
            items: [],
          }),
        );
      }
      if (
        url.pathname === "/api/v1/vacation-requests/103/return" &&
        init?.method === "POST"
      ) {
        const body = JSON.parse(String(init.body ?? "{}")) as {
          reason: string;
          period_ids: number[];
          comment: string;
        };
        returnBodies.push(body);
        const created = {
          id: 1,
          request_id: 103,
          period_id: 1031,
          author_account_id: 1,
          author_name: "Руководитель",
          author_role: "manager",
          kind: "revision",
          reason: body.reason,
          text: body.comment,
          created_at: "2026-02-01T10:00:00Z",
        };
        messages.push(created);
        return Promise.resolve(
          jsonResponse({
            id: 103,
            status: "revision",
            periods: [{ id: 1031, needs_revision: true, revision_note: body.comment }],
          }),
        );
      }
      if (url.pathname === "/api/v1/vacation-requests/103/messages") {
        return Promise.resolve(jsonResponse(messages));
      }
      if (url.pathname === "/api/v1/control-groups") {
        return Promise.resolve(
          jsonResponse({ items: groups, total: groups.length, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/calendar") {
        return Promise.resolve(jsonResponse({ years: [], days: [] }));
      }
      if (url.pathname === "/api/v1/control-groups/10/gantt") {
        return Promise.resolve(jsonResponse(ganttGroup10));
      }
      if (url.pathname === "/api/v1/control-groups/11/gantt") {
        return Promise.resolve(jsonResponse(ganttGroup11));
      }
      throw new Error(`Unexpected request: ${url.pathname}${url.search}`);
    });

    renderPage();

    const ganttRegion = await screen.findByRole("region", { name: "Диаграмма Ганта" });
    await waitFor(() => {
      expect(within(ganttRegion).getByText("Соколов Дмитрий")).toBeInTheDocument();
    });

    await userEvent.click(
      within(ganttRegion).getByRole("button", {
        name: /Соколов Дмитрий: 6 июля 2026 — 19 июля 2026/,
      }),
    );
    const detailsPanel = screen.getByRole("complementary", { name: "Детали диаграммы" });
    await userEvent.click(
      within(detailsPanel).getByRole("button", { name: "Запросить изменение" }),
    );

    const modal = await screen.findByRole("dialog", { name: "Запросить изменение" });
    await userEvent.click(within(modal).getByRole("button", { name: "Отправить" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Запросить изменение" })).not.toBeInTheDocument();
    });

    const collisionCall = fetchMock.mock.calls.find(
      ([input, init]) =>
        new URL(String(input), "http://localhost").pathname === "/api/v1/notifications/collisions" &&
        init?.method === "POST",
    );
    expect(collisionCall).toBeUndefined();

    const messageCall = fetchMock.mock.calls.find(
      ([input, init]) =>
        new URL(String(input), "http://localhost").pathname ===
          "/api/v1/vacation-requests/103/messages" && init?.method === "POST",
    );
    expect(messageCall).toBeUndefined();
    expect(returnBodies).toHaveLength(1);
    expect(returnBodies[0]).toMatchObject({ reason: "collision", period_ids: [1031] });
    expect(String(returnBodies[0].comment)).toContain("Просим изменить период отпуска");

    expect(await screen.findByText("Запрос на изменение отправлен")).toBeInTheDocument();
    expect(await screen.findByRole("region", { name: "Сообщения по заявке" })).toBeInTheDocument();
  });

  it("показывает пустое состояние «Нет данных за год» и ведёт на проверку заполнения", async () => {
    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/control-groups") {
        return Promise.resolve(
          jsonResponse({ items: groups.slice(0, 1), total: 1, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/calendar") {
        return Promise.resolve(jsonResponse({ years: [], days: [] }));
      }
      if (url.pathname === "/api/v1/control-groups/10/gantt") {
        return Promise.resolve(
          jsonResponse({
            ...ganttGroup10,
            members: ganttGroup10.members.map((member) => ({ ...member, vacations: [] })),
            collisions: [],
          }),
        );
      }
      throw new Error(`Unexpected request: ${url.pathname}${url.search}`);
    });

    renderPage();

    expect(await screen.findByText("Нет данных за год")).toBeInTheDocument();
    expect(screen.getByText(/За 2026 год нет сформированных периодов/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Проверить заполнение" }));
    await waitFor(() => {
      expect(screen.getByTestId("pathname")).toHaveTextContent("/dashboard");
    });
  });

  it("виртуализирует 200+ сотрудников по нескольким группам, скроллит, ищет и сворачивает группы (#117)", async () => {
    const vacationTemplate = ganttGroup10.members[0].vacations[0];
    const makeMembers = (count: number, prefix: string, startId: number) =>
      Array.from({ length: count }, (_, index) => {
        const employeeId = startId + index;
        const fullName = `${prefix} ${String(index + 1).padStart(3, "0")}`;
        return {
          employee_id: employeeId,
          full_name: fullName,
          is_active: true,
          primary_color: "#2D6BFF",
          roles: [{ id: 1, name: "Аналитик", color: "#2D6BFF" }],
          vacations:
            index % 15 === 0
              ? [
                  {
                    ...vacationTemplate,
                    request_id: 10_000 + employeeId,
                    period_id: 100_000 + employeeId,
                  },
                ]
              : [],
          compliance: makeCompliance(employeeId, fullName),
        };
      });

    const group10Members = makeMembers(120, "Сотрудник ПК", 1000);
    const group11Members = makeMembers(130, "Сотрудник ФУ", 2000);

    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/control-groups") {
        return Promise.resolve(
          jsonResponse({ items: groups, total: groups.length, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/calendar") {
        return Promise.resolve(jsonResponse({ years: [], days: [] }));
      }
      if (url.pathname === "/api/v1/control-groups/10/gantt") {
        return Promise.resolve(
          jsonResponse({
            ...ganttGroup10,
            members: group10Members,
            collisions: [],
          }),
        );
      }
      if (url.pathname === "/api/v1/control-groups/11/gantt") {
        return Promise.resolve(
          jsonResponse({
            ...ganttGroup11,
            members: group11Members,
            collisions: [],
          }),
        );
      }
      throw new Error(`Unexpected request: ${url.pathname}${url.search}`);
    });

    renderPage();

    const ganttRegion = await screen.findByRole("region", { name: "Диаграмма Ганта" });
    await waitFor(() => {
      expect(within(ganttRegion).getByText("Сотрудник ПК 001")).toBeInTheDocument();
    });

    const memberRows = () => within(ganttRegion).getAllByTestId("gantt-member-row");
    // 250 сотрудников в двух группах, но в DOM рендерится только видимое окно.
    expect(memberRows().length).toBeLessThan(40);
    expect(within(ganttRegion).queryByText("Сотрудник ПК 120")).not.toBeInTheDocument();
    expect(within(ganttRegion).queryByText("Сотрудник ФУ 130")).not.toBeInTheDocument();

    // Направляющая под курсором обновляется напрямую в DOM и скрывается при уходе.
    const firstTrack = memberRows()[0]?.lastElementChild as HTMLElement;
    firstTrack.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 1000,
        bottom: 44,
        width: 1000,
        height: 44,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    fireEvent.mouseMove(firstTrack, { clientX: 250 });
    const bodyMonthGuide = ganttRegion.querySelector(
      '[data-gantt-hover-guide="body-month"]',
    ) as HTMLElement;
    expect(bodyMonthGuide.style.display).toBe("");
    expect(bodyMonthGuide.style.width).not.toBe("");
    fireEvent.mouseLeave(firstTrack);
    expect(bodyMonthGuide.style.display).toBe("none");

    // Прокрутка к середине крупной группы подменяет видимые строки.
    const scrollContainer = within(ganttRegion).getByTestId("gantt-scroll");
    scrollContainer.scrollTop = 2000;
    fireEvent.scroll(scrollContainer);
    await waitFor(() => {
      expect(within(ganttRegion).getByText("Сотрудник ПК 050")).toBeInTheDocument();
    });
    expect(within(ganttRegion).queryByText("Сотрудник ПК 001")).not.toBeInTheDocument();
    expect(memberRows().length).toBeLessThan(40);

    // Поиск находит сотрудника во второй группе и ограничивает список.
    const searchInput = within(ganttRegion).getByRole("searchbox", {
      name: "Поиск сотрудников",
    });
    await userEvent.type(searchInput, "Сотрудник ФУ 130");
    await waitFor(() => {
      expect(within(ganttRegion).getByText("Сотрудник ФУ 130")).toBeInTheDocument();
    });
    expect(within(ganttRegion).queryByText("Сотрудник ПК 001")).not.toBeInTheDocument();
    expect(memberRows()).toHaveLength(1);

    await userEvent.clear(searchInput);
    await waitFor(() => {
      expect(within(ganttRegion).getByText("Сотрудник ПК 001")).toBeInTheDocument();
    });

    // Сворачивание группы скрывает её сотрудников, вторая группа остаётся.
    await userEvent.click(
      within(ganttRegion).getByRole("button", {
        name: "Свернуть группу «Платёжный контур»",
      }),
    );
    await waitFor(() => {
      expect(
        within(ganttRegion).queryByText("Сотрудник ПК 001"),
      ).not.toBeInTheDocument();
    });
    expect(
      within(ganttRegion).getByRole("button", {
        name: "Развернуть группу «Платёжный контур»",
      }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(within(ganttRegion).getByText("Сотрудник ФУ 001")).toBeInTheDocument();
    expect(memberRows().length).toBeLessThan(40);

    await userEvent.click(
      within(ganttRegion).getByRole("button", {
        name: "Развернуть группу «Платёжный контур»",
      }),
    );
    await waitFor(() => {
      expect(within(ganttRegion).getByText("Сотрудник ПК 001")).toBeInTheDocument();
    });
  });

  it("фильтрует коллизии по найденному сотруднику вместе со строками", async () => {
    const ganttWithCollisions = {
      ...ganttGroup10,
      collisions: [
        {
          control_group_id: 10,
          control_group_name: "Платёжный контур",
          role_id: 1,
          role_name: "Аналитик",
          role_color: "#2D6BFF",
          kind: "no_backup",
          severity: "warning",
          start_date: "2026-06-01",
          end_date: "2026-06-05",
          working_days_count: 5,
          active_role_members_count: 1,
          participants: [
            {
              employee_id: 1,
              full_name: "Кузнецова Анна Ивановна",
              request_id: 101,
              period_id: 1011,
              request_status: "pending",
              is_read_only: false,
            },
          ],
        },
        {
          control_group_id: 10,
          control_group_name: "Платёжный контур",
          role_id: 2,
          role_name: "Программист",
          role_color: "#C9A227",
          kind: "no_backup",
          severity: "warning",
          start_date: "2026-07-06",
          end_date: "2026-07-10",
          working_days_count: 5,
          active_role_members_count: 1,
          participants: [
            {
              employee_id: 2,
              full_name: "Соколов Дмитрий",
              request_id: 103,
              period_id: 1031,
              request_status: "pending",
              is_read_only: false,
            },
          ],
        },
      ],
    };

    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/control-groups") {
        return Promise.resolve(
          jsonResponse({ items: groups.slice(0, 1), total: 1, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/calendar") {
        return Promise.resolve(jsonResponse({ years: [], days: [] }));
      }
      if (url.pathname === "/api/v1/control-groups/10/gantt") {
        return Promise.resolve(jsonResponse(ganttWithCollisions));
      }
      throw new Error(`Unexpected request: ${url.pathname}${url.search}`);
    });

    renderPage();

    const ganttRegion = await screen.findByRole("region", { name: "Диаграмма Ганта" });
    await waitFor(() => {
      expect(within(ganttRegion).getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    });
    expect(
      within(ganttRegion).getByRole("button", { name: /Отсутствие дублёра: Аналитик/ }),
    ).toBeInTheDocument();
    expect(
      within(ganttRegion).getByRole("button", { name: /Отсутствие дублёра: Программист/ }),
    ).toBeInTheDocument();

    const searchInput = within(ganttRegion).getByRole("searchbox", {
      name: "Поиск сотрудников",
    });
    await userEvent.type(searchInput, "Кузнецова");
    await waitFor(() => {
      expect(within(ganttRegion).queryByText("Соколов Дмитрий")).not.toBeInTheDocument();
    });
    expect(
      within(ganttRegion).getByRole("button", { name: /Отсутствие дублёра: Аналитик/ }),
    ).toBeInTheDocument();
    expect(
      within(ganttRegion).queryByRole("button", { name: /Отсутствие дублёра: Программист/ }),
    ).not.toBeInTheDocument();

    await userEvent.clear(searchInput);
    await waitFor(() => {
      expect(
        within(ganttRegion).getByRole("button", { name: /Отсутствие дублёра: Программист/ }),
      ).toBeInTheDocument();
    });
  });

  it("скрывает действия и переписку для read-only участников коллизий", async () => {
    const requestedMessageUrls: string[] = [];
    const crossGroupGantt = {
      ...ganttGroup10,
      collisions: [
        {
          control_group_id: 10,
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
          participants: [
            {
              employee_id: 91,
              full_name: "Чужой Сотрудник Первый",
              request_id: null,
              period_id: null,
              request_status: "approved",
              is_read_only: true,
            },
            {
              employee_id: 92,
              full_name: "Чужой Сотрудник Второй",
              request_id: null,
              period_id: null,
              request_status: "pending",
              is_read_only: true,
            },
          ],
        },
        {
          control_group_id: 10,
          control_group_name: "Платёжный контур",
          role_id: 2,
          role_name: "Программист",
          role_color: "#C9A227",
          kind: "collision",
          severity: "potential",
          start_date: "2026-07-06",
          end_date: "2026-07-10",
          working_days_count: 5,
          active_role_members_count: 2,
          participants: [
            {
              employee_id: 2,
              full_name: "Соколов Дмитрий",
              request_id: 103,
              period_id: 1031,
              request_status: "pending",
              is_read_only: false,
            },
            {
              employee_id: 93,
              full_name: "Чужой Программист",
              request_id: null,
              period_id: null,
              request_status: "approved",
              is_read_only: true,
            },
          ],
        },
      ],
    };

    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/control-groups") {
        return Promise.resolve(
          jsonResponse({ items: groups.slice(0, 1), total: 1, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/calendar") {
        return Promise.resolve(jsonResponse({ years: [], days: [] }));
      }
      if (url.pathname === "/api/v1/control-groups/10/gantt") {
        return Promise.resolve(jsonResponse(crossGroupGantt));
      }
      if (/^\/api\/v1\/vacation-requests\/\d+\/messages$/.test(url.pathname)) {
        requestedMessageUrls.push(url.pathname);
        return Promise.resolve(jsonResponse([]));
      }
      throw new Error(`Unexpected request: ${url.pathname}${url.search}`);
    });

    renderPage();

    const ganttRegion = await screen.findByRole("region", { name: "Диаграмма Ганта" });
    await waitFor(() => {
      expect(within(ganttRegion).getByText("Соколов Дмитрий")).toBeInTheDocument();
    });

    // Полностью read-only коллизия: нет кнопки «Запросить изменение» и нет RequestMessageFeed
    await userEvent.click(
      within(ganttRegion).getByRole("button", { name: /Коллизия.*Аналитик/i }),
    );
    const detailsPanel = screen.getByRole("complementary", { name: "Детали диаграммы" });
    expect(within(detailsPanel).getByText("Чужой Сотрудник Первый")).toBeInTheDocument();
    expect(
      within(detailsPanel).queryByRole("button", { name: "Запросить изменение" }),
    ).not.toBeInTheDocument();
    expect(
      within(detailsPanel).queryByRole("region", { name: "Сообщения по заявке" }),
    ).not.toBeInTheDocument();
    expect(requestedMessageUrls).toEqual([]);

    // Смешанная коллизия: действия и лента только для редактируемого участника
    await userEvent.click(
      within(ganttRegion).getByRole("button", { name: /Коллизия.*Программист/i }),
    );
    expect(within(detailsPanel).getByText("Чужой Программист")).toBeInTheDocument();
    await waitFor(() => {
      expect(requestedMessageUrls).toEqual(["/api/v1/vacation-requests/103/messages"]);
    });
    await userEvent.click(
      within(detailsPanel).getByRole("button", { name: "Запросить изменение" }),
    );
    const modal = await screen.findByRole("dialog", { name: "Запросить изменение" });
    expect(within(modal).getAllByText("Соколов Дмитрий").length).toBeGreaterThan(0);
    expect(within(modal).queryByText("Чужой Программист")).not.toBeInTheDocument();
  });
});
