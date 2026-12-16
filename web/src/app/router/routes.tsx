import { Navigate, type RouteObject } from "react-router-dom";

import { RequireAuth } from "./guards/RequireAuth";
import { RequireRole } from "./guards/RequireRole";

import { AdminDashboardPage } from "@/pages/admin/AdminDashboardPage";
import { CampaignCreatePage } from "@/pages/campaigns/CampaignCreatePage";
import { CampaignPreviewPage } from "@/pages/campaigns/CampaignPreviewPage";
import { CampaignsPage } from "@/pages/campaigns/CampaignsPage";
import { DictionariesPage } from "@/pages/dictionaries/DictionariesPage";
import { EmployeeCreatePage } from "@/pages/employees/EmployeeCreatePage";
import { EmployeeImportPage } from "@/pages/employees/EmployeeImportPage";
import { EmployeesPage } from "@/pages/employees/EmployeesPage";
import { ForbiddenPage } from "@/pages/forbidden/ForbiddenPage";
import { GroupPage } from "@/pages/groups/GroupPage";
import { GroupsPage } from "@/pages/groups/GroupsPage";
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
        element: <CampaignsPage />,
      },
      { path: "campaigns/new", element: <CampaignCreatePage /> },
      { path: "campaigns/preview", element: <CampaignPreviewPage /> },
      {
        path: "employees",
        element: <EmployeesPage />,
      },
      { path: "employees/new", element: <EmployeeCreatePage /> },
      { path: "employees/import", element: <EmployeeImportPage /> },
      {
        path: "groups",
        element: <GroupsPage />,
      },
      { path: "groups/:groupId", element: <GroupPage /> },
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
        element: <DictionariesPage />,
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
