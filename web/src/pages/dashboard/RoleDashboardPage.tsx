import { useAuth } from "@/app/providers/useAuth";
import { AdminDashboardPage } from "@/pages/admin/AdminDashboardPage";

import { EmployeeDashboardPage } from "./EmployeeDashboardPage";
import { ManagerDashboardPage } from "./ManagerDashboardPage";

/** Общий маршрут `/dashboard`: выбирает обзор по системной роли пользователя. */
export function RoleDashboardPage() {
  const { user } = useAuth();

  if (!user) {
    return null;
  }

  if (user.systemRole === "admin") {
    return <AdminDashboardPage />;
  }

  if (user.systemRole === "manager") {
    return <ManagerDashboardPage />;
  }

  return <EmployeeDashboardPage />;
}
