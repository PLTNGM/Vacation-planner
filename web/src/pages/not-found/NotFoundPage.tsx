import { useNavigate } from "react-router-dom";

import { Button } from "@/shared/ui";

export function NotFoundPage() {
  const navigate = useNavigate();

  return (
    <div className="flex h-screen items-center justify-center overflow-hidden bg-page px-6">
      <div className="flex max-w-[420px] flex-col items-center text-center">
        <p className="text-[64px] leading-none font-bold tracking-[-0.04em] text-ink">404</p>
        <h1 className="mt-4 text-h2 font-bold text-ink">Страница не найдена</h1>
        <p className="mt-2 text-caption text-muted">
          Возможно, ссылка устарела или раздел ещё не открыт.
        </p>
        <Button className="mt-5" onClick={() => navigate("/dashboard")}>
          Вернуться на главную
        </Button>
      </div>
    </div>
  );
}
