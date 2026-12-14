import { Navigate, type RouteObject } from "react-router-dom";

import { RequireAuth } from "./guards/RequireAuth";
import { RequireRole } from "./guards/RequireRole";

import { AdminDashboardPage } from "@/pages/admin/AdminDashboardPage";
import { ForbiddenPage } from "@/pages/forbidden/ForbiddenPage";
import { LoginPage } from "@/pages/login/LoginPage";
import { NotFoundPage } from "@/pages/not-found/NotFoundPage";
import { PlaceholderPage } from "@/pages/placeholder/PlaceholderPage";
import { AppShell } from "@/widgets/app-shell";

/** Таблица маршрутов (structure.md, раздел 6). */
export const routes: RouteObject[] = [
  { path: "/", element: <Navigate to="/admin" replace /> },
  { path: "/login", element: <LoginPage /> },
  {
    path: "/admin",
    element: (
      <RequireAuth>
        <RequireRole role="admin">
          <AppShell />
        </RequireRole>
      </RequireAuth>
    ),
    children: [
      { index: true, element: <AdminDashboardPage /> },
      {
        path: "campaigns",
        element: (
          <PlaceholderPage
            title="Кампании"
            subtitle="Список кампаний, черновик и предпросмотр публикации (A8)"
          />
        ),
      },
      {
        path: "employees",
        element: (
          <PlaceholderPage
            title="Сотрудники"
            subtitle="Список сотрудников, карточка и импорт из файла (A2, A3)"
          />
        ),
      },
      {
        path: "groups",
        element: (
          <PlaceholderPage
            title="Контрольные группы"
            subtitle="Список групп, участники и матрица «Роль → сотрудники» (A5)"
          />
        ),
      },
      {
        path: "calendar",
        element: (
          <PlaceholderPage
            title="Производственный календарь"
            subtitle="Год, месяц и справочник праздников (A6, A7)"
          />
        ),
      },
      {
        path: "dictionaries",
        element: (
          <PlaceholderPage
            title="Справочники"
            subtitle="Роли в команде, подразделения и должности (A4)"
          />
        ),
      },
      {
        path: "reports",
        element: (
          <PlaceholderPage
            title="Отчёты и выгрузка"
            subtitle="Параметры выгрузки и предпросмотр формы Т-7 (A10)"
          />
        ),
      },
      {
        path: "access",
        element: (
          <PlaceholderPage
            title="Пользователи и доступы"
            subtitle="Системные роли и области ответственности (A11)"
          />
        ),
      },
      { path: "forbidden", element: <ForbiddenPage /> },
    ],
  },
  { path: "*", element: <NotFoundPage /> },
];
