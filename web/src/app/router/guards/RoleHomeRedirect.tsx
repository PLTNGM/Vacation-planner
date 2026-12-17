import { Navigate } from "react-router-dom";

import { useAuth } from "@/app/providers/useAuth";
import { getHomeRouteForRole } from "@/shared/config/permissions";

import { AuthLoadingScreen } from "./AuthLoadingScreen";

/** Перенаправляет с корневого маршрута `/` в рабочий кабинет по системной роли. */
export function RoleHomeRedirect() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return <AuthLoadingScreen />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <Navigate to={getHomeRouteForRole(user.systemRole)} replace />;
}
