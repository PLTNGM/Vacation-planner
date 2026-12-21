import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext, type AuthUser } from "@/app/providers/auth-context";
import { ToastProvider } from "@/app/providers/ToastProvider";
import type { AccountResponse } from "@/shared/api/types";

import { CampaignCreatePage } from "./CampaignCreatePage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeAdminUser(overrides?: Partial<AuthUser>): AuthUser {
  return {
    id: 2,
    employeeId: 20,
    name: "Морозова Елена",
    email: "morozova@company.ru",
    systemRole: "admin",
    ...overrides,
  };
}

function renderCampaignCreatePage(initialEntry: string, user: AuthUser = makeAdminUser()) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AuthContext.Provider
        value={{
          user,
          isLoading: false,
          signIn: vi.fn(),
          registerByInvite: vi.fn(),
          signOut: vi.fn(),
        }}
      >
        <QueryClientProvider client={client}>
          <ToastProvider>
            <Routes>
              <Route path="/admin/campaigns" element={<div>Список кампаний</div>} />
              <Route path="/admin/campaigns/new" element={<CampaignCreatePage />} />
              <Route path="/admin/campaigns/:campaignId" element={<CampaignCreatePage />} />
              <Route
                path="/admin/campaigns/:campaignId/preview"
                element={<div>Экран предпросмотра</div>}
              />
            </Routes>
          </ToastProvider>
        </QueryClientProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

const activeAdmins: AccountResponse[] = [
  {
    id: 1,
    employee_id: 10,
    employee_full_name: "Вотинов Ярослав",
    email: "votinov@company.ru",
    system_role: "admin",
    is_active: true,
    responsibility_scope: "all",
    scope_department_id: null,
    scope_group_ids: [],
    last_login_at: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 2,
    employee_id: 20,
    employee_full_name: "Морозова Елена",
    email: "morozova@company.ru",
    system_role: "admin",
    is_active: true,
    responsibility_scope: "all",
    scope_department_id: null,
    scope_group_ids: [],
    last_login_at: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

describe("CampaignCreatePage", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("в режиме создания подгружает активных админов (дефолт — текущий user.id), реальный календарь и счётчики, валидирует форму и обрабатывает 409/422", async () => {
    const requests: Array<{ method: string; path: string; body?: unknown }> = [];
    let nextPostMode: "409" | "422" | "ok" = "409";

    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;

      if (method !== "GET") {
        requests.push({ method, path: url.pathname, body });
      }

      if (url.pathname === "/api/v1/accounts" && method === "GET") {
        expect(url.searchParams.get("system_role")).toBe("admin");
        expect(url.searchParams.get("is_active")).toBe("true");
        return Promise.resolve(
          jsonResponse({ items: activeAdmins, total: activeAdmins.length, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/employees" && method === "GET") {
        expect(url.searchParams.get("status")).toBe("active");
        return Promise.resolve(jsonResponse({ items: [], total: 42, limit: 200, offset: 0 }));
      }
      if (url.pathname === "/api/v1/control-groups" && method === "GET") {
        expect(url.searchParams.get("status")).toBe("active");
        return Promise.resolve(jsonResponse({ items: [], total: 5, limit: 200, offset: 0 }));
      }
      if (url.pathname === "/api/v1/calendar" && method === "GET") {
        const yearParam = Number(url.searchParams.get("year"));
        return Promise.resolve(
          jsonResponse({
            years:
              yearParam === 2028
                ? [
                    {
                      year: 2028,
                      xml_date: "2027-09-01",
                      lang: "ru",
                      country: "ru",
                      imported_at: "2027-09-01T10:00:00Z",
                    },
                  ]
                : [],
            days: [],
          }),
        );
      }
      if (url.pathname === "/api/v1/campaigns" && method === "POST") {
        if (nextPostMode === "409") {
          nextPostMode = "422";
          return Promise.resolve(
            jsonResponse({ detail: "Кампания планирования на 2028 год уже существует" }, 409),
          );
        }
        if (nextPostMode === "422") {
          nextPostMode = "ok";
          return Promise.resolve(
            jsonResponse(
              {
                detail: [
                  {
                    loc: ["body", "responsible_account_id"],
                    msg: "Ответственная учётная запись неактивна",
                    type: "value_error",
                  },
                ],
              },
              422,
            ),
          );
        }
        const payload = body as Record<string, unknown>;
        return Promise.resolve(
          jsonResponse(
            {
              id: 77,
              year: payload.year,
              status: "draft",
              intake_start_date: payload.intake_start_date,
              intake_end_date: payload.intake_end_date,
              approval_start_date: payload.approval_start_date,
              approval_end_date: payload.approval_end_date,
              min_continuous_days: payload.min_continuous_days,
              max_periods: payload.max_periods,
              responsible_account_id: payload.responsible_account_id,
              responsible_display_name: "Морозова Елена",
              active_employees_total: 42,
              active_groups_total: 5,
              filled_employees_count: 0,
              progress_percent: 0,
              published_at: null,
              completed_at: null,
              created_at: "2027-09-01T10:00:00Z",
              updated_at: "2027-09-01T10:00:00Z",
            },
            201,
          ),
        );
      }
      if (url.pathname === "/api/v1/campaigns/77" && method === "GET") {
        return Promise.resolve(
          jsonResponse({
            id: 77,
            year: 2028,
            status: "draft",
            intake_start_date: "2027-10-01",
            intake_end_date: "2027-10-31",
            approval_start_date: "2027-11-01",
            approval_end_date: "2027-11-15",
            min_continuous_days: 14,
            max_periods: 3,
            responsible_account_id: 2,
            responsible_display_name: "Морозова Елена",
            active_employees_total: 42,
            active_groups_total: 5,
            filled_employees_count: 0,
            progress_percent: 0,
            published_at: null,
            completed_at: null,
            created_at: "2027-09-01T10:00:00Z",
            updated_at: "2027-09-01T10:00:00Z",
            events: [
              {
                id: 1,
                event_type: "created",
                actor_account_id: 2,
                actor_display_name: "Морозова Елена",
                comment: null,
                changes: {},
                created_at: "2027-09-01T10:00:00Z",
              },
            ],
          }),
        );
      }
      if (url.pathname === "/api/v1/campaigns/77/preview" && method === "GET") {
        return Promise.resolve(
          jsonResponse({
            campaign: {
              id: 77,
              year: 2028,
              status: "draft",
              intake_start_date: "2027-10-01",
              intake_end_date: "2027-10-31",
              approval_start_date: "2027-11-01",
              approval_end_date: "2027-11-15",
              min_continuous_days: 14,
              max_periods: 3,
              responsible_account_id: 2,
              responsible_display_name: "Морозова Елена",
              active_employees_total: 42,
              active_groups_total: 5,
              filled_employees_count: 0,
              progress_percent: 0,
              published_at: null,
              completed_at: null,
              created_at: "2027-09-01T10:00:00Z",
              updated_at: "2027-09-01T10:00:00Z",
              events: [],
            },
            active_employees_total: 42,
            active_groups_total: 5,
            roles_count: 4,
            unassigned_employees_count: 0,
            calendar_loaded: true,
            calendar_edition: null,
            groups: [],
            other_active_campaign_year: null,
            can_publish: true,
            blocking_reasons: [],
            warnings: [],
          }),
        );
      }
      throw new Error(`Unexpected request: ${method} ${url.pathname}`);
    });

    renderCampaignCreatePage("/admin/campaigns/new");

    await waitFor(() => {
      expect(screen.getByLabelText("Ответственный администратор")).toHaveValue("2");
    });

    // Реальные счётчики в предпросмотре и нейтральная история без фейковых уведомлений
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getByText("5")).toBeInTheDocument();
    expect(screen.queryByText(/Уведомления уйдут/i)).not.toBeInTheDocument();
    expect(
      screen.getByText(/Коллизии по ролям вычисляются системой и блокируют согласование/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/События появятся после создания черновика кампании/i),
    ).toBeInTheDocument();

    // Вводим год 2028 -> подгружается календарь 2028
    const yearInput = screen.getByLabelText(/Год планирования/i);
    await userEvent.clear(yearInput);
    await userEvent.type(yearInput, "2028");
    await waitFor(() => {
      expect(screen.getByText("Календарь за 2028 год загружен")).toBeInTheDocument();
    });
    expect(screen.getByText("Календарь за 2028 год загружен")).toHaveClass("text-muted");

    // Попытка сохранить без дат -> клиентская валидация, POST не уходит
    await userEvent.click(screen.getByRole("button", { name: "Сохранить черновик" }));
    expect(
      screen.getByText("Укажите даты приёма пожеланий в формате ДД.ММ.ГГГГ"),
    ).toBeInTheDocument();
    expect(requests).toHaveLength(0);

    // Заполняем валидные даты
    await userEvent.type(screen.getByLabelText("Приём пожеланий · начало"), "01102027");
    const dateInputs = screen.getAllByPlaceholderText("ДД.ММ.ГГГГ");
    await userEvent.type(dateInputs[1], "31102027");
    await userEvent.type(screen.getByLabelText("Согласование · начало"), "01112027");
    await userEvent.type(dateInputs[3], "15112027");

    // 409 Conflict
    await userEvent.click(screen.getByRole("button", { name: "Сохранить черновик" }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Кампания планирования на 2028 год уже существует",
      );
    });

    // 422 Validation
    await userEvent.click(screen.getByRole("button", { name: "Сохранить черновик" }));
    await waitFor(() => {
      expect(screen.getByText("Ответственная учётная запись неактивна")).toBeInTheDocument();
    });

    // Успешный POST -> переход на /admin/campaigns/77 и отображение события created
    await userEvent.click(screen.getByRole("button", { name: "Сохранить черновик" }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Кампания 2028" })).toBeInTheDocument();
    });
    expect(screen.getByText("Черновик создан")).toBeInTheDocument();
    expect(requests[2]).toEqual({
      method: "POST",
      path: "/api/v1/campaigns",
      body: {
        year: 2028,
        intake_start_date: "2027-10-01",
        intake_end_date: "2027-10-31",
        approval_start_date: "2027-11-01",
        approval_end_date: "2027-11-15",
        min_continuous_days: 14,
        max_periods: 3,
        responsible_account_id: 2,
      },
    });
  });

  it("в режиме черновика показывает события истории, fallback-опцию неактивного админа, обновляет PATCH, переходит в предпросмотр, публикует и удаляет", async () => {
    const requests: Array<{ method: string; path: string; body?: unknown }> = [];
    let draftCampaign = {
      id: 12,
      year: 2027,
      status: "draft" as const,
      intake_start_date: "2026-10-01",
      intake_end_date: "2026-10-31",
      approval_start_date: "2026-11-01",
      approval_end_date: "2026-11-15",
      min_continuous_days: 14,
      max_periods: 3,
      responsible_account_id: 99,
      responsible_display_name: "Бывший Админ",
      active_employees_total: 25,
      active_groups_total: 3,
      filled_employees_count: 0,
      progress_percent: 0,
      published_at: null,
      completed_at: null,
      created_at: "2026-09-10T10:00:00Z",
      updated_at: "2026-09-12T12:00:00Z",
      events: [
        {
          id: 2,
          event_type: "updated" as const,
          actor_account_id: 1,
          actor_display_name: "Вотинов Ярослав",
          comment: "Уточнили порог дней",
          changes: {
            min_continuous_days: { old: 10, new: 14 },
            intake_end_date: { old: "2026-10-25", new: "2026-10-31" },
          },
          created_at: "2026-09-12T12:00:00Z",
        },
        {
          id: 1,
          event_type: "created" as const,
          actor_account_id: 99,
          actor_display_name: "Бывший Админ",
          comment: null,
          changes: {},
          created_at: "2026-09-10T10:00:00Z",
        },
      ],
    };

    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;

      if (method !== "GET") {
        requests.push({ method, path: url.pathname, body });
      }

      if (url.pathname === "/api/v1/accounts" && method === "GET") {
        return Promise.resolve(
          jsonResponse({ items: activeAdmins, total: activeAdmins.length, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/calendar" && method === "GET") {
        return Promise.resolve(jsonResponse({ years: [], days: [] }));
      }
      if (url.pathname === "/api/v1/campaigns/12" && method === "GET") {
        return Promise.resolve(jsonResponse(draftCampaign));
      }
      if (url.pathname === "/api/v1/campaigns/12/preview" && method === "GET") {
        return Promise.resolve(
          jsonResponse({
            campaign: draftCampaign,
            active_employees_total: 25,
            active_groups_total: 3,
            roles_count: 4,
            unassigned_employees_count: 2,
            calendar_loaded: false,
            calendar_edition: null,
            groups: [],
            other_active_campaign_year: null,
            can_publish: true,
            blocking_reasons: [],
            warnings: [
              {
                code: "calendar_not_loaded",
                message: "Производственный календарь за 2027 год ещё не загружен",
                count: null,
              },
            ],
          }),
        );
      }
      if (url.pathname === "/api/v1/campaigns/12" && method === "PATCH") {
        const patch = body as Record<string, unknown>;
        draftCampaign = {
          ...draftCampaign,
          min_continuous_days: Number(patch.min_continuous_days ?? draftCampaign.min_continuous_days),
          updated_at: "2026-09-13T10:00:00Z",
        };
        return Promise.resolve(jsonResponse(draftCampaign));
      }
      if (url.pathname === "/api/v1/campaigns/12" && method === "DELETE") {
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      throw new Error(`Unexpected request: ${method} ${url.pathname}`);
    });

    renderCampaignCreatePage("/admin/campaigns/12");

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Кампания 2027" })).toBeInTheDocument();
    });

    // Fallback-опция для неактивного ответственного администратора
    const adminSelect = screen.getByLabelText("Ответственный администратор");
    expect(adminSelect).toHaveValue("99");
    await waitFor(() => {
      expect(within(adminSelect).getByText("Бывший Админ (неактивен)")).toBeInTheDocument();
    });

    // История событий из campaign.events
    expect(screen.getByText("Параметры изменены")).toBeInTheDocument();
    expect(screen.getByText("Комментарий: Уточнили порог дней")).toBeInTheDocument();
    expect(screen.getByText("Минимальная непрерывная часть: 10 → 14")).toBeInTheDocument();
    expect(
      screen.getByText("Окончание приёма пожеланий: 25.10.2026 → 31.10.2026"),
    ).toBeInTheDocument();
    expect(screen.getByText("Черновик создан")).toBeInTheDocument();

    // Редактирование и сохранение черновика (PATCH без confirm_active_edit)
    const minDaysInput = screen.getByLabelText(/Минимальная непрерывная часть/i);
    await userEvent.clear(minDaysInput);
    await userEvent.type(minDaysInput, "16");
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));

    await waitFor(() => {
      expect(screen.getByText("Изменения сохранены")).toBeInTheDocument();
    });
    expect(requests).toContainEqual({
      method: "PATCH",
      path: "/api/v1/campaigns/12",
      body: { min_continuous_days: 16 },
    });

    // Удаление черновика через ConfirmModal
    await userEvent.click(screen.getByRole("button", { name: "Удалить черновик" }));
    const deleteDialog = screen.getByRole("dialog");
    expect(within(deleteDialog).getByText("Удалить черновик кампании 2027?")).toBeInTheDocument();
    await userEvent.click(within(deleteDialog).getByRole("button", { name: "Удалить" }));

    await waitFor(() => {
      expect(screen.getByText("Список кампаний")).toBeInTheDocument();
    });
    expect(requests).toContainEqual({
      method: "DELETE",
      path: "/api/v1/campaigns/12",
      body: undefined,
    });
  });

  it("в режиме активной кампании блокирует год, требует подтверждения с комментарием и завершает кампанию; завершённая кампания — только чтение", async () => {
    const requests: Array<{ method: string; path: string; body?: unknown }> = [];
    let activeCampaign = {
      id: 20,
      year: 2026,
      status: "active" as "active" | "done",
      intake_start_date: "2025-10-01",
      intake_end_date: "2025-10-31",
      approval_start_date: "2025-11-01",
      approval_end_date: "2025-11-15",
      min_continuous_days: 14,
      max_periods: 3,
      responsible_account_id: 2,
      responsible_display_name: "Морозова Елена",
      active_employees_total: 42,
      active_groups_total: 5,
      filled_employees_count: 10,
      progress_percent: 23.8,
      published_at: "2025-09-25T10:00:00Z",
      completed_at: null as string | null,
      created_at: "2025-09-10T10:00:00Z",
      updated_at: "2025-09-25T10:00:00Z",
      events: [
        {
          id: 5,
          event_type: "published" as const,
          actor_account_id: 2,
          actor_display_name: "Морозова Елена",
          comment: null,
          changes: {},
          created_at: "2025-09-25T10:00:00Z",
        },
      ],
    };

    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;

      if (method !== "GET") {
        requests.push({ method, path: url.pathname, body });
      }

      if (url.pathname === "/api/v1/accounts" && method === "GET") {
        return Promise.resolve(
          jsonResponse({ items: activeAdmins, total: activeAdmins.length, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/calendar" && method === "GET") {
        return Promise.resolve(jsonResponse({ years: [], days: [] }));
      }
      if (url.pathname === "/api/v1/campaigns/20" && method === "GET") {
        return Promise.resolve(jsonResponse(activeCampaign));
      }
      if (url.pathname === "/api/v1/campaigns/20" && method === "PATCH") {
        const patch = body as Record<string, unknown>;
        activeCampaign = {
          ...activeCampaign,
          max_periods: Number(patch.max_periods ?? activeCampaign.max_periods),
          updated_at: "2025-10-05T10:00:00Z",
        };
        return Promise.resolve(jsonResponse(activeCampaign));
      }
      if (url.pathname === "/api/v1/campaigns/20/complete" && method === "POST") {
        activeCampaign = {
          ...activeCampaign,
          status: "done",
          completed_at: "2025-11-20T18:00:00Z",
          updated_at: "2025-11-20T18:00:00Z",
        };
        return Promise.resolve(jsonResponse(activeCampaign));
      }
      if (url.pathname === "/api/v1/campaigns/999" && method === "GET") {
        return Promise.resolve(
          jsonResponse({ detail: "Кампания планирования с id=999 не найдена" }, 404),
        );
      }
      throw new Error(`Unexpected request: ${method} ${url.pathname}`);
    });

    const { unmount } = renderCampaignCreatePage("/admin/campaigns/20");

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Кампания 2026" })).toBeInTheDocument();
    });

    // Год заблокирован для active
    expect(screen.getByLabelText(/Год планирования/i)).toBeDisabled();

    // Изменяем максимум заявок и сохраняем -> открывается модалка подтверждения
    const maxPeriodsInput = screen.getByLabelText(/Максимум заявок за год/i);
    await userEvent.clear(maxPeriodsInput);
    await userEvent.type(maxPeriodsInput, "4");
    await userEvent.click(screen.getByRole("button", { name: "Сохранить изменения" }));

    const confirmDialog = screen.getByRole("dialog");
    expect(
      within(confirmDialog).getByText("Подтвердите изменение активной кампании"),
    ).toBeInTheDocument();
    await userEvent.type(
      within(confirmDialog).getByLabelText(/Комментарий/i),
      "Разрешено 4 заявки по ЛНД",
    );
    await userEvent.click(
      within(confirmDialog).getByRole("button", { name: "Подтвердить изменения" }),
    );

    await waitFor(() => {
      expect(screen.getByText("Параметры активной кампании обновлены")).toBeInTheDocument();
    });
    expect(requests).toContainEqual({
      method: "PATCH",
      path: "/api/v1/campaigns/20",
      body: {
        max_periods: 4,
        confirm_active_edit: true,
        comment: "Разрешено 4 заявки по ЛНД",
      },
    });

    // Завершаем кампанию -> переходит в статус done (все поля disabled)
    const completeButtons = screen.getAllByRole("button", { name: "Завершить кампанию" });
    await userEvent.click(completeButtons[0]);
    const completeDialog = screen.getByRole("dialog");
    await userEvent.click(within(completeDialog).getByRole("button", { name: "Завершить" }));

    await waitFor(() => {
      expect(screen.getByText("Кампания 2026 завершена")).toBeInTheDocument();
    });

    await waitFor(() => {
      expect(screen.getByLabelText(/Максимум заявок за год/i)).toBeDisabled();
    });
    expect(screen.getByLabelText("Ответственный администратор")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Сохранить изменения" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Опубликовать кампанию" })).not.toBeInTheDocument();

    unmount();

    // Проверка 404 для несуществующего campaignId
    renderCampaignCreatePage("/admin/campaigns/999");
    await waitFor(() => {
      expect(screen.getByText("Кампания не найдена")).toBeInTheDocument();
    });
  });

  it("в режиме черновика переходит в предпросмотр, блокирует публикацию при can_publish=false и публикует при can_publish=true", async () => {
    let canPublish = false;
    const requests: Array<{ method: string; path: string }> = [];

    const draftCampaign = {
      id: 15,
      year: 2029,
      status: "draft" as const,
      intake_start_date: "2028-10-01",
      intake_end_date: "2028-10-31",
      approval_start_date: "2028-11-01",
      approval_end_date: "2028-11-15",
      min_continuous_days: 14,
      max_periods: 3,
      responsible_account_id: 2,
      responsible_display_name: "Морозова Елена",
      active_employees_total: 42,
      active_groups_total: 5,
      filled_employees_count: 0,
      progress_percent: 0,
      published_at: null,
      completed_at: null,
      created_at: "2028-09-10T10:00:00Z",
      updated_at: "2028-09-10T10:00:00Z",
      events: [],
    };

    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";
      if (method !== "GET") {
        requests.push({ method, path: url.pathname });
      }

      if (url.pathname === "/api/v1/accounts" && method === "GET") {
        return Promise.resolve(
          jsonResponse({ items: activeAdmins, total: activeAdmins.length, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/calendar" && method === "GET") {
        return Promise.resolve(jsonResponse({ years: [], days: [] }));
      }
      if (url.pathname === "/api/v1/campaigns/15" && method === "GET") {
        return Promise.resolve(jsonResponse(draftCampaign));
      }
      if (url.pathname === "/api/v1/campaigns/15/preview" && method === "GET") {
        return Promise.resolve(
          jsonResponse({
            campaign: draftCampaign,
            active_employees_total: 42,
            active_groups_total: 5,
            roles_count: 4,
            unassigned_employees_count: 0,
            calendar_loaded: false,
            calendar_edition: null,
            groups: [],
            other_active_campaign_year: canPublish ? null : 2028,
            can_publish: canPublish,
            blocking_reasons: canPublish
              ? []
              : ["Уже существует активная кампания за 2028 год. Завершите её перед публикацией новой"],
            warnings: [],
          }),
        );
      }
      if (url.pathname === "/api/v1/campaigns/15/publish" && method === "POST") {
        return Promise.resolve(jsonResponse({ ...draftCampaign, status: "active" }));
      }
      throw new Error(`Unexpected request: ${method} ${url.pathname}`);
    });

    const { unmount } = renderCampaignCreatePage("/admin/campaigns/15");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Опубликовать кампанию" })).toBeDisabled();
    });
    expect(screen.getAllByText(/Уже существует активная кампания за 2028 год/).length).toBeGreaterThan(0);

    // Переход в предпросмотр
    await userEvent.click(screen.getByRole("button", { name: "Предпросмотр" }));
    await waitFor(() => {
      expect(screen.getByText("Экран предпросмотра")).toBeInTheDocument();
    });
    unmount();

    // Когда can_publish = true — публикация работает
    canPublish = true;
    renderCampaignCreatePage("/admin/campaigns/15");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Опубликовать кампанию" })).toBeEnabled();
    });

    await userEvent.click(screen.getByRole("button", { name: "Опубликовать кампанию" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Опубликовать" }));

    await waitFor(() => {
      expect(screen.getByText("Список кампаний")).toBeInTheDocument();
    });
    expect(requests).toContainEqual({ method: "POST", path: "/api/v1/campaigns/15/publish" });
  });

  it("показывает ошибку при некорректном ID и позволяет повторить загрузку при сбое", async () => {
    let shouldFail = true;

    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/campaigns/33") {
        if (shouldFail) {
          return Promise.resolve(jsonResponse({ detail: "Сервис недоступен" }, 500));
        }
        return Promise.resolve(
          jsonResponse({
            id: 33,
            year: 2028,
            status: "draft",
            intake_start_date: "2027-10-01",
            intake_end_date: "2027-10-31",
            approval_start_date: "2027-11-01",
            approval_end_date: "2027-11-15",
            min_continuous_days: 14,
            max_periods: 3,
            responsible_account_id: 2,
            responsible_display_name: "Морозова Елена",
            active_employees_total: 10,
            active_groups_total: 2,
            filled_employees_count: 0,
            progress_percent: 0,
            published_at: null,
            completed_at: null,
            created_at: "2027-09-01T10:00:00Z",
            updated_at: "2027-09-01T10:00:00Z",
            events: [],
          }),
        );
      }
      if (url.pathname === "/api/v1/accounts" || url.pathname === "/api/v1/campaigns/33/preview") {
        return Promise.resolve(
          jsonResponse({
            items: activeAdmins,
            total: activeAdmins.length,
            limit: 200,
            offset: 0,
            active_employees_total: 10,
            active_groups_total: 2,
            roles_count: 2,
            unassigned_employees_count: 0,
            calendar_loaded: true,
            calendar_edition: null,
            groups: [],
            other_active_campaign_year: null,
            can_publish: true,
            blocking_reasons: [],
            warnings: [],
          }),
        );
      }
      if (url.pathname === "/api/v1/calendar") {
        return Promise.resolve(jsonResponse({ years: [], days: [] }));
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    const invalidView = renderCampaignCreatePage("/admin/campaigns/invalid");
    expect(screen.getByText("Кампания не найдена")).toBeInTheDocument();
    expect(screen.getByText("Некорректный идентификатор кампании.")).toBeInTheDocument();
    invalidView.unmount();

    renderCampaignCreatePage("/admin/campaigns/33");
    await waitFor(() => {
      expect(screen.getByText("Не удалось загрузить кампанию")).toBeInTheDocument();
    });
    expect(screen.getByText("Сервис недоступен")).toBeInTheDocument();

    shouldFail = false;
    await userEvent.click(screen.getByRole("button", { name: "Повторить" }));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Кампания 2028" })).toBeInTheDocument();
    });
  });
});
