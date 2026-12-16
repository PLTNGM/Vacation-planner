import { Plus, Upload, Users } from "lucide-react";import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { useToast } from "@/app/providers/useToast";
import { mockCampaign } from "@/mocks/dashboard";
import { mockEmployees, mockEmployeesSummary, type MockEmployee } from "@/mocks/employees";
import {
  buttonClassName,
  Card,
  EmptyState,
  RowActionsMenu,
  SearchInput,
  StatTile,
  StatusChip,
} from "@/shared/ui";

/**
 * Колонки таблицы: ширину первой колонки задаёт самое длинное имя, остальные —
 * заголовки и значения; свободное место равномерно распределяется между колонками
 * (`justify-between`), поэтому разрыв растёт только при длинном содержимом.
 */
const GRID = "col-span-full grid grid-cols-subgrid items-center gap-x-4";

function matches(employee: MockEmployee, query: string): boolean {
  return (
    employee.fullName.toLowerCase().includes(query) ||
    employee.personnelNumber.includes(query) ||
    employee.department.toLowerCase().includes(query) ||
    employee.position.toLowerCase().includes(query)
  );
}

/**
 * A2 · Шаг 1 — список сотрудников (`/admin/employees`).
 * Раскладка повторяет списочные экраны A5/A8: заголовок с кнопками,
 * плитки-сводка, карточка с поиском и таблицей на всю ширину контента.
 */
export function EmployeesPage() {
  const { notify } = useToast();
  const [query, setQuery] = useState("");

  const employees = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return mockEmployees;
    return mockEmployees.filter((employee) => matches(employee, normalized));
  }, [query]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-h1 font-bold text-ink">Сотрудники</h1>
          <p className="mt-2 text-body text-muted">
            {mockEmployeesSummary.total} сотрудников · 3 контрольные группы · кампания{" "}
            {mockCampaign.year}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/admin/employees/import"
            className={buttonClassName({ variant: "secondary" })}
          >
            <Upload aria-hidden size={16} strokeWidth={1.5} />
            Импорт из файла
          </Link>
          <Link to="/admin/employees/new" className={buttonClassName()}>
            <Plus aria-hidden size={16} strokeWidth={2} />
            Новый сотрудник
          </Link>
        </div>
      </header>

      <div className="grid shrink-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Всего сотрудников"
          value={mockEmployeesSummary.total}
          hint={`в кампании ${mockCampaign.year} — ${mockEmployeesSummary.inCampaign}`}
        />
        <StatTile
          label="Заполнили пожелания"
          value={mockCampaign.filled}
          hint={`${mockCampaign.percent.toLocaleString("ru-RU")}% от штата`}
        />
        <StatTile
          label="Без учётной записи"
          value={mockEmployeesSummary.withoutAccount}
          hint="не могут войти в систему"
        />
        <StatTile
          label="Уволены"
          value={mockEmployeesSummary.dismissed}
          hint="не участвуют в кампании"
        />
      </div>

      <Card
        className="min-h-0 flex-1"
        title="Все сотрудники"
        count={employees.length}
        subtitle={`Подразделение, должность, контрольные группы и доступ в систему`}
        actions={
          <SearchInput
            className="w-[300px]"
            placeholder="Поиск по ФИО или табельному"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        }
        bodyClassName="pt-[18px]"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Показано {employees.length} из {mockEmployeesSummary.total} сотрудников
            </span>
            <span className="text-faint">
              Сотрудник может входить в несколько контрольных групп
            </span>
          </div>
        }
      >
        <div className="scrollbar-subtle overflow-x-auto">
          <div className="grid grid-cols-[max-content_max-content_max-content_max-content_max-content_max-content_max-content_auto] justify-between">
            <div
              className={`${GRID} border-b border-line-soft pb-2 text-table-head font-bold whitespace-nowrap text-faint uppercase`}
            >
              <span>Сотрудник</span>
              <span>Табельный</span>
              <span>Подразделение</span>
              <span>Должность</span>
              <span>Групп</span>
              <span>Учётная запись</span>
              <span>Статус</span>
              <span className="text-right">
                <span className="sr-only">Действия</span>
              </span>
            </div>

            <ul className="contents [&>li+li]:border-t [&>li+li]:border-line-soft">
              {employees.map((employee) => (
                <li key={employee.id} className={`${GRID} h-[50px]`}>
                  <span className="truncate text-[12.5px] leading-[15px] font-semibold text-ink">
                    {employee.fullName}
                  </span>
                  <span className="whitespace-nowrap text-[12px] leading-[15px] text-ink-soft">
                    {employee.personnelNumber}
                  </span>
                  <span className="whitespace-nowrap text-[12px] leading-[15px] text-ink-soft">
                    {employee.department}
                  </span>
                  <span className="whitespace-nowrap text-[12px] leading-[15px] text-ink-soft">
                    {employee.position}
                  </span>
                  <span className="text-[12px] leading-[15px] font-medium text-ink-soft">
                    {employee.groups}
                  </span>
                  <span
                    className={
                      employee.hasAccount
                        ? "whitespace-nowrap text-[12px] leading-[15px] text-ink-soft"
                        : "whitespace-nowrap text-[12px] leading-[15px] text-faint"
                    }
                  >
                    {employee.hasAccount ? "Есть" : "Нет"}
                  </span>
                  <span>
                    <StatusChip tone={employee.status === "active" ? "dark" : "muted"}>
                      {employee.status === "active" ? "Работает" : "Уволен"}
                    </StatusChip>
                  </span>
                  <span className="flex justify-end">
                    <RowActionsMenu
                      ariaLabel={`Действия: ${employee.fullName}`}
                      items={[
                        {
                          label: "Редактировать сотрудника",
                          onClick: () =>
                            notify({
                              title: employee.fullName,
                              description:
                                "Карточка сотрудника и редактирование появятся следующим шагом.",
                              tone: "info",
                            }),
                        },
                        {
                          label: "Пожелания к отпуску",
                          onClick: () =>
                            notify({
                              title: employee.fullName,
                              description: "Пожелания и периоды отпуска появятся в карточке.",
                              tone: "info",
                            }),
                        },
                      ]}
                    />
                  </span>
                </li>
              ))}
            </ul>

            {employees.length === 0 ? (
              <EmptyState
                className="col-span-full"
                icon={<Users size={32} strokeWidth={1.5} />}
                title="Сотрудники не найдены"
                description="Измените поисковый запрос или добавьте нового сотрудника."
                action={
                  <Link to="/admin/employees/new" className={buttonClassName()}>
                    <Plus aria-hidden size={16} strokeWidth={2} />
                    Новый сотрудник
                  </Link>
                }
              />
            ) : null}
          </div>
        </div>
      </Card>
    </div>
  );
}
