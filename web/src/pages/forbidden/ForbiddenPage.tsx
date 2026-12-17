import { ShieldAlert } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { useAuth } from "@/app/providers/useAuth";
import { getHomeRouteForRole } from "@/shared/config/permissions";
import { Button } from "@/shared/ui";

export function ForbiddenPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const homeRoute = user ? getHomeRouteForRole(user.systemRole) : "/login";

  return (
    <div className="flex flex-1 items-center justify-center px-6">
      <div className="flex max-w-[420px] flex-col items-center text-center">
        <ShieldAlert aria-hidden size={32} strokeWidth={1.5} className="text-faint" />
        <h1 className="mt-3 text-h2 font-bold text-ink">Нет доступа</h1>
        <p className="mt-2 text-caption text-muted">
          У вашей учётной записи нет прав на этот раздел. Обратитесь к администратору.
        </p>
        <Button className="mt-5" onClick={() => navigate(homeRoute)}>
          На главную
        </Button>
      </div>
    </div>
  );
}
