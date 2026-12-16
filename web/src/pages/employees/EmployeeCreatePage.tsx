import { useNavigate } from "react-router-dom";

import { useToast } from "@/app/providers/useToast";
import {
  EmployeeAccountCard,
  EmployeeBalanceCard,
  EmployeeForm,
  useEmployeeForm,
  type EmployeeFormValues,
} from "@/features/employee-create";
import { mockCampaign, mockGroups } from "@/mocks/dashboard";
import { mockTeamRoles } from "@/mocks/dictionaries";
import { Button } from "@/shared/ui";

/** Участие в контрольных группах выбирается только из активных групп (A5). */
const membershipGroups = mockGroups
  .filter((group) => group.status === "active")
  .map((group) => ({ id: group.id, name: group.name }));

/**
 * A2 · Добавление сотрудника и учётной записи (`/admin/employees/new`).
 * Макет FigCraft: фрейм `A2 · Добавление сотрудника и учётной записи` — карточка 1010,
 * справа 506: остаток отпуска и учётная запись, кнопки прижаты к низу правой колонки.
 */
export function EmployeeCreatePage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const employee = useEmployeeForm();

  const onSubmit = (values: EmployeeFormValues) => {
    // Backend сотрудников ещё не готов: сохраняем в демонстрационном режиме.
    notify({
      title: "Сотрудник сохранён",
      description: `${values.fullName} · табельный номер ${values.personnelNumber}`,
      tone: "success",
    });
    navigate("/admin/employees");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto xl:overflow-hidden">
      <header className="shrink-0">
        <h1 className="text-[26px] leading-[32px] font-bold text-ink">Новый сотрудник</h1>
        <p className="mt-1.5 text-[13px] leading-4 text-muted">
          Сотрудники · карточка и учётная запись · кампания {mockCampaign.year}
        </p>
      </header>

      <div className="grid gap-3 xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(0,1fr)_506px]">
        <EmployeeForm
          employee={employee}
          groups={membershipGroups}
          roles={mockTeamRoles}
          onSubmit={employee.form.handleSubmit(onSubmit)}
        />

        <div className="flex min-h-0 flex-col gap-2.5">
          <EmployeeBalanceCard year={mockCampaign.year} balance={employee.balance} />

          <EmployeeAccountCard
            enabled={employee.accountEnabled}
            role={employee.systemRole}
            onEnabledChange={employee.setAccountEnabled}
            onRoleChange={employee.setSystemRole}
          />

          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2">
            <Button
              variant="secondary"
              className="min-w-[130px]"
              onClick={() => navigate("/admin/employees")}
            >
              Отмена
            </Button>
            <Button type="submit" form="employee-form" className="min-w-[180px]">
              Сохранить
            </Button>
          </footer>
        </div>
      </div>
    </div>
  );
}
