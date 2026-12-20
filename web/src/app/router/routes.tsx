import type { RouteObject } from "react-router-dom";

import { AdminDashboardPage } from "@/pages/admin/AdminDashboardPage";
import { CalendarPage } from "@/pages/calendar/CalendarPage";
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
import { RegisterPage } from "@/pages/register/RegisterPage";
import { ExportPreviewPage } from "@/pages/reports/ExportPreviewPage";
import { ReportsPage } from "@/pages/reports/ReportsPage";
import { AppShell } from "@/widgets/app-shell";

import { RequireAuth } from "./guards/RequireAuth";
import { RequireRole } from "./guards/RequireRole";
import { RoleHomeRedirect } from "./guards/RoleHomeRedirect";

/** Таблица маршрутов (structure.md, раздел 6). */
export const routes: RouteObject[] = [
  { path: "/", element: <RoleHomeRedirect /> },
  { path: "/login", element: <LoginPage /> },
  { path: "/register", element: <RegisterPage /> },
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
            <CampaignsPage />
          </RequireRole>
        ),
      },
      {
        path: "campaigns/new",
        element: (
          <RequireRole role="admin">
            <CampaignCreatePage />
          </RequireRole>
        ),
      },
      {
        path: "campaigns/:campaignId",
        element: (
          <RequireRole role="admin">
            <CampaignCreatePage />
          </RequireRole>
        ),
      },
      {
        path: "campaigns/:campaignId/preview",
        element: (
          <RequireRole role="admin">
            <CampaignPreviewPage />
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
            <EmployeeImportPage />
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
            <CalendarPage />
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
            <ReportsPage />
          </RequireRole>
        ),
      },
      {
        path: "reports/export/preview",
        element: (
          <RequireRole role="manager">
            <ExportPreviewPage />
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
