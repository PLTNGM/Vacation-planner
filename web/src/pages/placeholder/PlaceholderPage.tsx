import { Construction } from "lucide-react";
import type { ReactNode } from "react";

import { Card, EmptyState } from "@/shared/ui";

type PlaceholderPageProps = {
  title: string;
  subtitle: string;
  /** Ссылки на уже готовые экраны раздела (A2, A3 и т.д.). */
  actions?: ReactNode;
};

/** Каркас маршрута: страница заведена, содержимое появится отдельной задачей. */
export function PlaceholderPage({ title, subtitle, actions }: PlaceholderPageProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">{title}</h1>
          <p className="mt-2 text-body text-muted">{subtitle}</p>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </header>

      <Card className="min-h-0 flex-1">
        <EmptyState
          icon={<Construction size={32} strokeWidth={1.5} />}
          title="Экран в разработке"
          description="Маршрут, каркас и токены готовы. Наполнение появится в следующей задаче по scenario.md."
        />
      </Card>
    </div>
  );
}
