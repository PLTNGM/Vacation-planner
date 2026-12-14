import { ShieldAlert } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { Button } from "@/shared/ui";

export function ForbiddenPage() {
  const navigate = useNavigate();

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-6">
      <div className="flex max-w-[420px] flex-col items-center text-center">
        <ShieldAlert aria-hidden size={32} strokeWidth={1.5} className="text-faint" />
        <h1 className="mt-3 text-h2 font-bold text-ink">Нет доступа</h1>
        <p className="mt-2 text-caption text-muted">
          У вашей учётной записи нет прав на этот раздел. Обратитесь к администратору.
        </p>
        <Button className="mt-5" onClick={() => navigate("/admin")}>
          На главную
        </Button>
      </div>
    </div>
  );
}
