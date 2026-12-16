import { Navigate, type RouteObject } from "react-router-dom";

import { useAuth } from "@/app/providers/useAuth";
import { AdminDashboardPage } from "@/pages/admin/AdminDashboardPage";
import { DictionariesPage } from "@/pages/dictionaries/DictionariesPage";
import { EmployeeCreatePage } from "@/pages/employees/EmployeeCreatePage";
import { EmployeesPage } from "@/pages/employees/EmployeesPage";
import { ForbiddenPage } from "@/pages/forbidden/ForbiddenPage";
import { GroupPage } from "@/pages/groups/GroupPage";
import { GroupsPage } from "@/pages/groups/GroupsPage";
import { LoginPage } from "@/pages/login/LoginPage";
import { NotFoundPage } from "@/pages/not-found/NotFoundPage";
import { PlaceholderPage } from "@/pages/placeholder/PlaceholderPage";
import { getHomeRouteForRole } from "@/shared/config/permissions";
import { AppShell } from "@/widgets/app-shell";

import { AuthLoadingScreen } from "./guards/AuthLoadingScreen";
import { RequireAuth } from "./guards/RequireAuth";
import { RequireRole } from "./guards/RequireRole";

const DISABLED_SUBTITLE = "Раздел отключён: серверное API ещё не реализовано";

function RoleHomeRedirect() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return <AuthLoadingScreen />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <Navigate to={getHomeRouteForRole(user.systemRole)} replace />;
}

/** Таблица маршрутов (structure.md, раздел 6). */
export const routes: RouteObject[] = [
  { path: "/", element: <RoleHomeRedirect /> },
  { path: "/login", element: <LoginPage /> },
  {
    path: "/admin",
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      {
        index: true,
        element: (
          <RequireRole role="admin">
            <AdminDashboardPage />
          </RequireRole>
        ),
      },
      {
        path: "campaigns",
        element: (
          <RequireRole role="admin">
            <PlaceholderPage title="Кампании планирования" subtitle={DISABLED_SUBTITLE} />
          </RequireRole>
        ),
      },
      {
        path: "campaigns/new",
        element: (
          <RequireRole role="admin">
            <PlaceholderPage title="Новая кампания" subtitle={DISABLED_SUBTITLE} />
          </RequireRole>
        ),
      },
      {
        path: "campaigns/preview",
        element: (
          <RequireRole role="admin">
            <PlaceholderPage title="Предпросмотр кампании" subtitle={DISABLED_SUBTITLE} />
          </RequireRole>
        ),
      },
      {
        path: "employees",
        element: (
          <RequireRole role="manager">
            <EmployeesPage />
          </RequireRole>
        ),
      },
      {
        path: "employees/new",
        element: (
          <RequireRole role="admin">
            <EmployeeCreatePage />
          </RequireRole>
        ),
      },
      {
        path: "employees/import",
        element: (
          <RequireRole role="admin">
            <PlaceholderPage title="Импорт сотрудников" subtitle={DISABLED_SUBTITLE} />
          </RequireRole>
        ),
      },
      {
        path: "groups",
        element: (
          <RequireRole role="employee">
            <GroupsPage />
          </RequireRole>
        ),
      },
      {
        path: "groups/:groupId",
        element: (
          <RequireRole role="employee">
            <GroupPage />
          </RequireRole>
        ),
      },
      {
        path: "calendar",
        element: (
          <RequireRole role="employee">
            <PlaceholderPage
              title="Производственный календарь"
              subtitle="Год, месяц и справочник праздников (A6, A7)"
            />
          </RequireRole>
        ),
      },
      {
        path: "dictionaries",
        element: (
          <RequireRole role="manager">
            <DictionariesPage />
          </RequireRole>
        ),
      },
      {
        path: "reports",
        element: (
          <RequireRole role="manager">
            <PlaceholderPage
              title="Отчёты и выгрузка"
              subtitle="Параметры выгрузки и предпросмотр формы Т-7 (A10)"
            />
          </RequireRole>
        ),
      },
      {
        path: "access",
        element: (
          <RequireRole role="admin">
            <PlaceholderPage
              title="Пользователи и доступы"
              subtitle="Системные роли и области ответственности (A11)"
            />
          </RequireRole>
        ),
      },
      { path: "forbidden", element: <ForbiddenPage /> },
    ],
  },
  { path: "*", element: <NotFoundPage /> },
];
