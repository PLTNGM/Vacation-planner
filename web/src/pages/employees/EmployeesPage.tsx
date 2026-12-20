import { Plus, Upload, Users } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { useAuth } from "@/app/providers/useAuth";
import { useToast } from "@/app/providers/useToast";
import { useAllAccountsQuery } from "@/entities/account";
import {
  useAllEmployeesQuery,
  useArchiveEmployeeMutation,
  useUpdateEmployeeMutation,
} from "@/entities/employee";
import { EmployeeEditModal } from "@/features/employees";
import { isApiError } from "@/shared/api/errors";
import type { AccountResponse, EmployeeResponse, EntityStatusFilter } from "@/shared/api/types";
import { roleLabels } from "@/shared/config/permissions";
import { cn } from "@/shared/lib/cn";
import { pluralize } from "@/shared/lib/format";
import { useDebouncedValue } from "@/shared/lib/useDebouncedValue";
import {
  Button,
  buttonClassName,
  Card,
  ConfirmModal,
  EmptyState,
  RowActionsMenu,
  SearchInput,
  Select,
  Skeleton,
  StatTile,
  StatusChip,
} from "@/shared/ui";

const ADMIN_GRID =
  "col-span-full grid grid-cols-[minmax(180px,1.4fr)_100px_minmax(120px,1fr)_minmax(120px,1fr)_88px_150px_110px_44px] items-center gap-x-4";
const READONLY_GRID =
  "col-span-full grid grid-cols-[minmax(180px,1.4fr)_100px_minmax(120px,1fr)_minmax(120px,1fr)_88px_110px] items-center gap-x-4";

function formatAccountStatus(account: AccountResponse | undefined): {
  label: string;
  muted: boolean;
} {
  if (!account) {
    return { label: "Нет", muted: true };
  }
  if (!account.is_active) {
    return { label: "Отключена", muted: true };
  }
  return { label: `Есть (${roleLabels[account.system_role]})`, muted: false };
}

/**
 * A2 · Шаг 1 — список сотрудников (`/admin/employees`).
 * Загружает реальный список сотрудников из `/api/v1/employees` и (для admin)
 * сопоставляет учётные записи из `/api/v1/accounts`.
 */
export function EmployeesPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const isAdmin = user?.systemRole === "admin";

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<EntityStatusFilter>("all");
  const [editingEmployee, setEditingEmployee] = useState<EmployeeResponse | null>(null);
  const [employeeToArchive, setEmployeeToArchive] = useState<EmployeeResponse | null>(null);

  const debouncedQuery = useDebouncedValue(query, 300);
  const normalizedQuery = debouncedQuery.trim();

  const employeesQuery = useAllEmployeesQuery({
    status: statusFilter,
    q: normalizedQuery || undefined,
  });
  const allEmployeesQuery = useAllEmployeesQuery({ status: "all" });

  const accountsQuery = useAllAccountsQuery({}, { enabled: isAdmin });
  const updateEmployeeMutation = useUpdateEmployeeMutation();
  const archiveEmployeeMutation = useArchiveEmployeeMutation();

  const employees = useMemo(() => employeesQuery.data?.items ?? [], [employeesQuery.data?.items]);
  const allEmployees = useMemo(
    () => allEmployeesQuery.data?.items ?? employees,
    [allEmployeesQuery.data?.items, employees],
  );
  const totalEmployees =
    allEmployeesQuery.data?.total ?? employeesQuery.data?.total ?? employees.length;
  const activeCount = useMemo(
    () => allEmployees.filter((employee) => employee.is_active).length,
    [allEmployees],
  );
  const archivedCount = useMemo(
    () => allEmployees.filter((employee) => !employee.is_active).length,
    [allEmployees],
  );

  const uniqueDepartments = useMemo(() => {
    const set = new Set<string>();
    for (const employee of allEmployees) {
      const value = employee.department?.trim();
      if (value) {
        set.add(value);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "ru"));
  }, [allEmployees]);

  const uniquePositions = useMemo(() => {
    const set = new Set<string>();
    for (const employee of allEmployees) {
      const value = employee.position?.trim();
      if (value) {
        set.add(value);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "ru"));
  }, [allEmployees]);

  const accountByEmployeeId = useMemo(() => {
    const map = new Map<number, AccountResponse>();
    for (const account of accountsQuery.data?.items ?? []) {
      if (account.employee_id !== null) {
        map.set(account.employee_id, account);
      }
    }
    return map;
  }, [accountsQuery.data?.items]);

  const withoutAccountCount = useMemo(
    () => employees.filter((employee) => !accountByEmployeeId.has(employee.id)).length,
    [employees, accountByEmployeeId],
  );

  const closeEditModal = useCallback(() => {
    setEditingEmployee(null);
  }, []);

  const handleConfirmArchive = async () => {
    if (!employeeToArchive) return;
    const target = employeeToArchive;
    try {
      await archiveEmployeeMutation.mutateAsync(target.id);
      setEmployeeToArchive(null);
      notify({
        title: "Сотрудник перенесён в архив",
        description: target.full_name,
        tone: "success",
      });
    } catch (error) {
      notify({
        title: "Не удалось изменить статус сотрудника",
        description: isApiError(error) ? error.message : "Попробуйте повторить позже",
        tone: "error",
      });
    }
  };

  const handleRestore = async (employee: EmployeeResponse) => {
    try {
      await updateEmployeeMutation.mutateAsync({
        employeeId: employee.id,
        payload: { is_active: true },
      });
      notify({
        title: "Сотрудник восстановлен",
        description: employee.full_name,
        tone: "success",
      });
    } catch (error) {
      notify({
        title: "Не удалось изменить статус сотрудника",
        description: isApiError(error) ? error.message : "Попробуйте повторить позже",
        tone: "error",
      });
    }
  };

  const gridClass = isAdmin ? ADMIN_GRID : READONLY_GRID;
  const loadErrorMessage = isApiError(employeesQuery.error)
    ? employeesQuery.error.message
    : undefined;
  const employeesWord = pluralize(totalEmployees, ["сотрудник", "сотрудника", "сотрудников"]);
  const employeesFromWord =
    totalEmployees % 10 === 1 && totalEmployees % 100 !== 11 ? "сотрудника" : "сотрудников";

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-h1 font-bold text-ink">Сотрудники</h1>
          <p className="mt-2 text-body text-muted">
            {totalEmployees} {employeesWord} · активных: {activeCount}
          </p>
        </div>

        {isAdmin ? (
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
        ) : null}
      </header>

      <div
        className={cn(
          "grid shrink-0 grid-cols-1 gap-4 sm:grid-cols-2",
          isAdmin ? "xl:grid-cols-4" : "xl:grid-cols-3",
        )}
      >
        <StatTile label="Всего сотрудников" value={totalEmployees} hint="в организации" />
        <StatTile label="Работают" value={activeCount} hint="активных сотрудников" />
        {isAdmin ? (
          <StatTile
            label="Без учётной записи"
            value={accountsQuery.isPending || accountsQuery.isError ? "—" : withoutAccountCount}
            hint="не могут войти в систему"
          />
        ) : null}
        <StatTile label="В архиве" value={archivedCount} hint="скрыты из активного списка" />
      </div>

      <Card
        className="min-h-0 flex-1"
        title="Все сотрудники"
        count={employees.length}
        subtitle="Подразделение, должность, норма отпуска и статус"
        actions={
          <>
            <Select
              aria-label="Статус сотрудников"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as EntityStatusFilter)}
              className="h-9 w-[170px] bg-surface-soft text-[12px]"
            >
              <option value="all">Все статусы</option>
              <option value="active">Работают</option>
              <option value="archived">В архиве</option>
            </Select>

            <SearchInput
              className="w-[300px]"
              placeholder="Поиск по ФИО, e-mail или табельному"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </>
        }
        bodyClassName="pt-[18px]"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Показано {employees.length} из {totalEmployees} {employeesFromWord}
            </span>
            <span className="text-faint">
              Сотрудник может входить в несколько контрольных групп
            </span>
          </div>
        }
      >
        <div className="scrollbar-subtle overflow-x-auto">
          <div className="grid">
            <div
              className={`${gridClass} border-b border-line-soft pb-2 text-table-head font-bold whitespace-nowrap text-faint uppercase`}
            >
              <span>Сотрудник</span>
              <span>Табельный</span>
              <span>Подразделение</span>
              <span>Должность</span>
              <span>Отпуск</span>
              {isAdmin ? <span>Учётная запись</span> : null}
              <span>Статус</span>
              {isAdmin ? (
                <span className="text-right">
                  <span className="sr-only">Действия</span>
                </span>
              ) : null}
            </div>

            {employeesQuery.isPending ? (
              <div aria-label="Загрузка списка сотрудников" className="contents">
                {Array.from({ length: 5 }).map((_, index) => (
                  <div
                    key={index}
                    className={cn(
                      gridClass,
                      "h-[56px] border-b border-line-soft last:border-b-0",
                    )}
                  >
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="h-4 w-16" />
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-4 w-12" />
                    {isAdmin ? <Skeleton className="h-4 w-24" /> : null}
                    <Skeleton className="h-6 w-20" />
                    {isAdmin ? <Skeleton className="ml-auto h-7 w-7" /> : null}
                  </div>
                ))}
              </div>
            ) : employeesQuery.isError ? (
              <EmptyState
                className="col-span-full"
                title="Не удалось загрузить сотрудников"
                description={loadErrorMessage ?? "Проверьте соединение и попробуйте снова"}
                action={
                  <Button
                    variant="secondary"
                    onClick={() => {
                      void employeesQuery.refetch();
                    }}
                  >
                    Повторить
                  </Button>
                }
              />
            ) : (
              <>
                <ul className="contents [&>li+li]:border-t [&>li+li]:border-line-soft">
                  {employees.map((employee) => {
                    const accountStatus = isAdmin
                      ? formatAccountStatus(accountByEmployeeId.get(employee.id))
                      : null;

                    return (
                      <li key={employee.id} className={`${gridClass} min-h-[56px] py-2`}>
                        <span className="min-w-0">
                          <span className="block truncate text-[12.5px] leading-[15px] font-semibold text-ink">
                            {employee.full_name}
                          </span>
                          <span className="mt-0.5 block truncate text-[11px] leading-[14px] text-muted">
                            {employee.email}
                          </span>
                        </span>

                        <span className="whitespace-nowrap text-[12px] leading-[15px] text-ink-soft">
                          {employee.tab_number ?? "—"}
                        </span>

                        <span className="truncate text-[12px] leading-[15px] text-ink-soft">
                          {employee.department ?? "—"}
                        </span>

                        <span className="truncate text-[12px] leading-[15px] text-ink-soft">
                          {employee.position ?? "—"}
                        </span>

                        <span className="whitespace-nowrap text-[12px] leading-[15px] font-medium text-ink-soft">
                          {employee.annual_vacation_days} дн.
                        </span>

                        {accountStatus ? (
                          <span
                            className={
                              accountStatus.muted
                                ? "whitespace-nowrap text-[12px] leading-[15px] text-faint"
                                : "whitespace-nowrap text-[12px] leading-[15px] text-ink-soft"
                            }
                          >
                            {accountStatus.label}
                          </span>
                        ) : null}

                        <span>
                          <StatusChip tone={employee.is_active ? "dark" : "muted"}>
                            {employee.is_active ? "Работает" : "В архиве"}
                          </StatusChip>
                        </span>

                        {isAdmin ? (
                          <span className="flex justify-end">
                            <RowActionsMenu
                              ariaLabel={`Действия: ${employee.full_name}`}
                              items={[
                                {
                                  label: "Редактировать сотрудника",
                                  onClick: () => setEditingEmployee(employee),
                                },
                                {
                                  label: employee.is_active
                                    ? "Архивировать"
                                    : "Восстановить из архива",
                                  tone: employee.is_active ? "danger" : "default",
                                  onClick: () => {
                                    if (employee.is_active) {
                                      setEmployeeToArchive(employee);
                                    } else {
                                      void handleRestore(employee);
                                    }
                                  },
                                },
                              ]}
                            />
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>

                {employees.length === 0 ? (
                  <EmptyState
                    className="col-span-full"
                    icon={<Users size={32} strokeWidth={1.5} />}
                    title="Сотрудники не найдены"
                    description={
                      normalizedQuery || statusFilter !== "all"
                        ? "Измените поисковый запрос или фильтр статуса."
                        : isAdmin
                          ? "Добавьте первого сотрудника."
                          : "Список сотрудников пока пуст."
                    }
                    action={
                      isAdmin ? (
                        <Link to="/admin/employees/new" className={buttonClassName()}>
                          <Plus aria-hidden size={16} strokeWidth={2} />
                          Новый сотрудник
                        </Link>
                      ) : undefined
                    }
                  />
                ) : null}
              </>
            )}
          </div>
        </div>
      </Card>

      {editingEmployee ? (
        <EmployeeEditModal
          key={editingEmployee.id}
          employee={editingEmployee}
          departments={uniqueDepartments}
          positions={uniquePositions}
          onClose={closeEditModal}
        />
      ) : null}

      <ConfirmModal
        open={employeeToArchive !== null}
        title="Архивировать сотрудника?"
        description={
          employeeToArchive
            ? `Сотрудник ${employeeToArchive.full_name} будет перенесён в архив и скрыт из активных списков.`
            : undefined
        }
        confirmLabel="Архивировать"
        isLoading={archiveEmployeeMutation.isPending}
        onConfirm={handleConfirmArchive}
        onCancel={() => setEmployeeToArchive(null)}
      />
    </div>
  );
}
