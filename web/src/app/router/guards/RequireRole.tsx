import type { ReactNode } from "react";

import { Navigate } from "react-router-dom";

import { useAuth } from "@/app/providers/useAuth";
import { ForbiddenPage } from "@/pages/forbidden/ForbiddenPage";
import { hasRole, type SystemRole } from "@/shared/config/permissions";

import { AuthLoadingScreen } from "./AuthLoadingScreen";

/** Проверяет системную роль (иерархия admin ⊃ manager ⊃ employee). */
export function RequireRole({ role, children }: { role: SystemRole; children: ReactNode }) {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return <AuthLoadingScreen />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!hasRole(user.systemRole, role)) {
    return <ForbiddenPage />;
  }

  return <>{children}</>;
}
