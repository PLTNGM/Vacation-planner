import type { ReactNode } from "react";

import { Navigate } from "react-router-dom";

import { useAuth } from "@/app/providers/useAuth";
import { ForbiddenPage } from "@/pages/forbidden/ForbiddenPage";
import { hasRole, type Role } from "@/shared/config/permissions";

/** Проверяет системную роль (иерархия admin ⊃ manager ⊃ employee). */
export function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { user } = useAuth();

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!hasRole(user.role, role)) {
    return <ForbiddenPage />;
  }

  return <>{children}</>;
}
