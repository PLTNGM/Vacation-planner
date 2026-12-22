import { useNavigate } from "react-router-dom";

import { useSelectedYear } from "@/app/providers/useSelectedYear";
import { useToast } from "@/app/providers/useToast";
import {
  VacationGantt,
  type GanttVacationActionContext,
} from "@/features/vacation-gantt";

/**
 * R2 · «Графики отпусков» (`/admin/graphics`).
 * Отдельный маршрут для руководителя и администратора с диаграммой Ганта по контрольным группам.
 */
export function VacationGraphicsPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const { selectedYear } = useSelectedYear();

  const handleMessageEmployee = (context: GanttVacationActionContext) => {
    notify({
      title: "Сообщение сотруднику",
      description: `${context.member.full_name}: форма запроса изменения периода будет доступна в сценарии R3.`,
      tone: "info",
    });
  };

  const handleReturnForRevision = (context: GanttVacationActionContext) => {
    notify({
      title: "Возврат на доработку",
      description: `${context.member.full_name}: форма возврата заявки будет доступна в сценарии R5.`,
      tone: "info",
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">Графики отпусков</h1>
          <p className="mt-2 text-body text-muted">
            Диаграмма Ганта по контрольным группам за {selectedYear} год
          </p>
        </div>
      </header>

      <div className="mt-4 flex min-h-0 flex-1 flex-col">
        <VacationGantt
          year={selectedYear}
          onMessageEmployee={handleMessageEmployee}
          onReturnForRevision={handleReturnForRevision}
          onCheckFill={() => navigate("/dashboard")}
        />
      </div>
    </div>
  );
}
