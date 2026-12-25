import { Navigate, type RouteObject } from "react-router-dom";

import { AccessPage } from "@/pages/access/AccessPage";
import { ApprovalsPage } from "@/pages/approvals";
import { CalendarPage } from "@/pages/calendar/CalendarPage";
import { CampaignCreatePage } from "@/pages/campaigns/CampaignCreatePage";
import { CampaignPreviewPage } from "@/pages/campaigns/CampaignPreviewPage";
import { CampaignsPage } from "@/pages/campaigns/CampaignsPage";
import { RoleDashboardPage } from "@/pages/dashboard";
import { DictionariesPage } from "@/pages/dictionaries/DictionariesPage";
import { EmployeeCreatePage } from "@/pages/employees/EmployeeCreatePage";
import { EmployeeEditPage } from "@/pages/employees/EmployeeEditPage";
import { EmployeeImportPage } from "@/pages/employees/EmployeeImportPage";
import { EmployeesPage } from "@/pages/employees/EmployeesPage";
import { ForbiddenPage } from "@/pages/forbidden/ForbiddenPage";
import { GroupPage } from "@/pages/groups/GroupPage";
import { GroupsPage } from "@/pages/groups/GroupsPage";
import { VacationGraphicsPage } from "@/pages/graphics";
import { HistoryPage } from "@/pages/history";
import { LoginPage } from "@/pages/login/LoginPage";
import { MySchedulePage } from "@/pages/my-schedule";
import { MyVacationsPage } from "@/pages/my-vacations";
import { NotFoundPage } from "@/pages/not-found/NotFoundPage";
import { NotificationsPage } from "@/pages/notifications";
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
    path: "/dashboard",
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [{ index: true, element: <RoleDashboardPage /> }],
  },
  {
    path: "/my-vacations",
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      {
        index: true,
        element: (
          <RequireRole role="employee" exact>
            <MyVacationsPage />
          </RequireRole>
        ),
      },
    ],
  },
  {
    path: "/my-schedule",
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      {
        index: true,
        element: (
          <RequireRole role="employee" exact>
            <MySchedulePage />
          </RequireRole>
        ),
      },
    ],
  },
  {
    path: "/notifications",
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [{ index: true, element: <NotificationsPage /> }],
  },
  {
    path: "/admin",
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <Navigate to="/dashboard" replace /> },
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
        path: "approvals",
        element: (
          <RequireRole role="manager">
            <ApprovalsPage />
          </RequireRole>
        ),
      },
      {
        path: "graphics",
        element: (
          <RequireRole role="manager">
            <VacationGraphicsPage />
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
        path: "employees/:employeeId/edit",
        element: (
          <RequireRole role="admin">
            <EmployeeEditPage />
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
        path: "history",
        element: (
          <RequireRole role="manager">
            <HistoryPage />
          </RequireRole>
        ),
      },
      {
        path: "access",
        element: (
          <RequireRole role="admin">
            <AccessPage />
          </RequireRole>
        ),
      },
      { path: "forbidden", element: <ForbiddenPage /> },
    ],
  },
  { path: "*", element: <NotFoundPage /> },
];
