import type { ReactNode } from "react";

import { Navigate } from "react-router-dom";

import { useAuth } from "@/app/providers/useAuth";
import { ForbiddenPage } from "@/pages/forbidden/ForbiddenPage";
import { hasRole, type SystemRole } from "@/shared/config/permissions";

import { AuthLoadingScreen } from "./AuthLoadingScreen";

/**
 * Проверяет системную роль (иерархия admin ⊃ manager ⊃ employee).
 * При `exact` требует точного совпадения роли (например, employee-only страницы).
 */
export function RequireRole({
  role,
  exact = false,
  children,
}: {
  role: SystemRole;
  exact?: boolean;
  children: ReactNode;
}) {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return <AuthLoadingScreen />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const allowed = exact ? user.systemRole === role : hasRole(user.systemRole, role);
  if (!allowed) {
    return <ForbiddenPage />;
  }

  return <>{children}</>;
}
