import { Plus, Users } from "lucide-react";
import { useCallback, useId, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { useAuth } from "@/app/providers/useAuth";
import { useToast } from "@/app/providers/useToast";
import { useAccountsQuery } from "@/entities/account";
import {
  useArchiveEmployeeMutation,
  useEmployeesQuery,
  useUpdateEmployeeMutation,
} from "@/entities/employee";
import { isApiError } from "@/shared/api/errors";
import type { AccountResponse, EmployeeResponse, EntityStatusFilter } from "@/shared/api/types";
import { roleLabels } from "@/shared/config/permissions";
import { cn } from "@/shared/lib/cn";
import { pluralize } from "@/shared/lib/format";
import {
  Button,
  buttonClassName,
  Card,
  EmptyState,
  Input,
  Modal,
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

type EditFormState = {
  last_name: string;
  first_name: string;
  middle_name: string;
  email: string;
  tab_number: string;
  department: string;
  position: string;
  annual_vacation_days: string;
};

type EditFieldErrors = Partial<Record<keyof EditFormState, string>>;

function toEditFormState(employee: EmployeeResponse): EditFormState {
  return {
    last_name: employee.last_name,
    first_name: employee.first_name,
    middle_name: employee.middle_name ?? "",
    email: employee.email,
    tab_number: employee.tab_number ?? "",
    department: employee.department ?? "",
    position: employee.position ?? "",
    annual_vacation_days: String(employee.annual_vacation_days),
  };
}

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
  const editDepartmentsListId = useId();

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<EntityStatusFilter>("all");

  const [editingEmployee, setEditingEmployee] = useState<EmployeeResponse | null>(null);
  const [editValues, setEditValues] = useState<EditFormState>({
    last_name: "",
    first_name: "",
    middle_name: "",
    email: "",
    tab_number: "",
    department: "",
    position: "",
    annual_vacation_days: "28",
  });
  const [fieldErrors, setFieldErrors] = useState<EditFieldErrors>({});
  const [formError, setFormError] = useState<string>();

  const normalizedQuery = query.trim();

  const employeesQuery = useEmployeesQuery({
    status: statusFilter,
    q: normalizedQuery || undefined,
    limit: 200,
  });

  const accountsQuery = useAccountsQuery({ limit: 200 }, { enabled: isAdmin });
  const updateEmployeeMutation = useUpdateEmployeeMutation();
  const archiveEmployeeMutation = useArchiveEmployeeMutation();

  const employees = useMemo(() => employeesQuery.data?.items ?? [], [employeesQuery.data?.items]);
  const totalEmployees = employeesQuery.data?.total ?? employees.length;
  const activeCount = useMemo(
    () => employees.filter((employee) => employee.is_active).length,
    [employees],
  );
  const archivedCount = useMemo(
    () => employees.filter((employee) => !employee.is_active).length,
    [employees],
  );

  const uniqueDepartments = useMemo(() => {
    const set = new Set<string>();
    for (const employee of employees) {
      const value = employee.department?.trim();
      if (value) {
        set.add(value);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "ru"));
  }, [employees]);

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

  const openEditModal = (employee: EmployeeResponse) => {
    setEditingEmployee(employee);
    setEditValues(toEditFormState(employee));
    setFieldErrors({});
    setFormError(undefined);
  };

  const closeEditModal = useCallback(() => {
    setEditingEmployee(null);
  }, []);

  const updateEditField = (field: keyof EditFormState, value: string) => {
    setEditValues((prev) => ({ ...prev, [field]: value }));
    setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    setFormError(undefined);
  };

  const submitEdit = async () => {
    if (!editingEmployee) return;

    const nextErrors: EditFieldErrors = {};
    const lastName = editValues.last_name.trim();
    const firstName = editValues.first_name.trim();
    const middleName = editValues.middle_name.trim();
    const email = editValues.email.trim();
    const tabNumber = editValues.tab_number.trim();
    const department = editValues.department.trim();
    const position = editValues.position.trim();
    const rawDays = editValues.annual_vacation_days.trim();
    const annualDays = Number(rawDays);

    if (!lastName) {
      nextErrors.last_name = "Укажите фамилию";
    }
    if (!firstName) {
      nextErrors.first_name = "Укажите имя";
    }
    if (!email) {
      nextErrors.email = "Укажите рабочий e-mail";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      nextErrors.email = "Неверный формат e-mail";
    }
    if (
      rawDays === "" ||
      !Number.isInteger(annualDays) ||
      annualDays < 0 ||
      annualDays > 366
    ) {
      nextErrors.annual_vacation_days = "Укажите целое число от 0 до 366";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setFormError(undefined);

    try {
      const updated = await updateEmployeeMutation.mutateAsync({
        employeeId: editingEmployee.id,
        payload: {
          last_name: lastName,
          first_name: firstName,
          middle_name: middleName || null,
          email,
          tab_number: tabNumber || null,
          department: department || null,
          position: position || null,
          annual_vacation_days: annualDays,
        },
      });
      setEditingEmployee(null);
      notify({
        title: "Данные сотрудника обновлены",
        description: updated.full_name,
        tone: "success",
      });
    } catch (error) {
      if (isApiError(error)) {
        if (error.isValidation) {
          const serverFields = error.fieldErrors();
          const mapped: EditFieldErrors = {
            last_name: serverFields.last_name,
            first_name: serverFields.first_name,
            middle_name: serverFields.middle_name,
            email: serverFields.email,
            tab_number: serverFields.tab_number,
            department: serverFields.department,
            position: serverFields.position,
            annual_vacation_days: serverFields.annual_vacation_days,
          };
          setFieldErrors(mapped);
          if (!Object.values(mapped).some(Boolean)) {
            setFormError(error.message);
          }
          return;
        }
        setFormError(error.message);
        return;
      }
      setFormError("Не удалось сохранить изменения");
    }
  };

  const handleToggleArchive = async (employee: EmployeeResponse) => {
    try {
      if (employee.is_active) {
        await archiveEmployeeMutation.mutateAsync(employee.id);
        notify({
          title: "Сотрудник перенесён в архив",
          description: employee.full_name,
          tone: "success",
        });
      } else {
        await updateEmployeeMutation.mutateAsync({
          employeeId: employee.id,
          payload: { is_active: true },
        });
        notify({
          title: "Сотрудник восстановлен",
          description: employee.full_name,
          tone: "success",
        });
      }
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
  const isSaving = updateEmployeeMutation.isPending;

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
        <StatTile label="Всего сотрудников" value={totalEmployees} hint="по выбранным фильтрам" />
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
              Показано {employees.length} из {totalEmployees} сотрудников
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
                                  onClick: () => openEditModal(employee),
                                },
                                {
                                  label: employee.is_active
                                    ? "Архивировать"
                                    : "Восстановить из архива",
                                  tone: employee.is_active ? "danger" : "default",
                                  onClick: () => {
                                    void handleToggleArchive(employee);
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

      <Modal
        open={editingEmployee !== null}
        title="Редактирование сотрудника"
        description={editingEmployee?.full_name}
        onClose={closeEditModal}
        footer={
          <>
            <Button variant="secondary" onClick={closeEditModal} disabled={isSaving}>
              Отмена
            </Button>
            <Button
              onClick={() => {
                void submitEdit();
              }}
              disabled={isSaving}
            >
              {isSaving ? "Сохранение..." : "Сохранить"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3.5 pb-2">
          {formError ? (
            <p
              role="alert"
              className="rounded-control border border-danger/30 bg-danger/5 px-3 py-2 text-caption text-danger"
            >
              {formError}
            </p>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Фамилия"
              required
              value={editValues.last_name}
              error={fieldErrors.last_name}
              onChange={(event) => updateEditField("last_name", event.target.value)}
            />
            <Input
              label="Имя"
              required
              value={editValues.first_name}
              error={fieldErrors.first_name}
              onChange={(event) => updateEditField("first_name", event.target.value)}
            />
          </div>

          <Input
            label="Отчество"
            value={editValues.middle_name}
            error={fieldErrors.middle_name}
            onChange={(event) => updateEditField("middle_name", event.target.value)}
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Рабочий e-mail"
              required
              type="email"
              value={editValues.email}
              error={fieldErrors.email}
              onChange={(event) => updateEditField("email", event.target.value)}
            />
            <Input
              label="Табельный номер"
              value={editValues.tab_number}
              error={fieldErrors.tab_number}
              onChange={(event) => updateEditField("tab_number", event.target.value)}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Подразделение"
              list={editDepartmentsListId}
              value={editValues.department}
              error={fieldErrors.department}
              onChange={(event) => updateEditField("department", event.target.value)}
            />
            <Input
              label="Должность"
              value={editValues.position}
              error={fieldErrors.position}
              onChange={(event) => updateEditField("position", event.target.value)}
            />
          </div>

          <datalist id={editDepartmentsListId}>
            {uniqueDepartments.map((department) => (
              <option key={department} value={department} />
            ))}
          </datalist>

          <Input
            label="Ежегодный отпуск, дней"
            required
            inputMode="numeric"
            value={editValues.annual_vacation_days}
            error={fieldErrors.annual_vacation_days}
            onChange={(event) => updateEditField("annual_vacation_days", event.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}
