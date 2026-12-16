import { Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { useToast } from "@/app/providers/useToast";
import { useSetGroupMemberRolesMutation } from "@/entities/control-group";
import { useEmployeesQuery } from "@/entities/employee";
import { isApiError } from "@/shared/api/errors";
import type { ControlGroupMemberResponse, RoleResponse } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import { Button, Input, Modal } from "@/shared/ui";

type AddMemberModalProps = {
  groupId: number;
  /** Режим «Изменить роли»: сотрудник зафиксирован, редактируется набор ролей. */
  editing: ControlGroupMemberResponse | null;
  existingMemberIds: number[];
  roles: RoleResponse[];
  onClose: () => void;
};

/**
 * Модалка A5 «Добавить участника» / «Изменить роли»:
 * выбор активного сотрудника (из `/api/v1/employees?status=active&limit=200`)
 * и мультивыбор ролей (`role_ids: number[]`, минимум 1 роль).
 */
export function AddMemberModal({
  groupId,
  editing,
  existingMemberIds,
  roles,
  onClose,
}: AddMemberModalProps) {
  const { notify } = useToast();
  const employeesQuery = useEmployeesQuery(
    { status: "active", limit: 200 },
    { enabled: editing === null },
  );
  const setMemberRolesMutation = useSetGroupMemberRolesMutation();

  const candidates = useMemo(() => {
    const items = employeesQuery.data?.items ?? [];
    const existingSet = new Set(existingMemberIds);
    return items.filter((employee) => !existingSet.has(employee.id));
  }, [employeesQuery.data?.items, existingMemberIds]);

  const [query, setQuery] = useState("");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | null>(
    editing?.employee_id ?? null,
  );
  const [listOpen, setListOpen] = useState(false);
  const [selectedRoleIds, setSelectedRoleIds] = useState<number[]>(() =>
    editing ? editing.roles.map((role) => role.id) : [],
  );
  const [formError, setFormError] = useState<string>();
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onMouseDown = (event: MouseEvent) => {
      if (listRef.current && !listRef.current.contains(event.target as Node)) {
        setListOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, []);

  const normalizedQuery = query.trim().toLowerCase();
  const filteredCandidates =
    selectedEmployeeId !== null || !normalizedQuery
      ? candidates
      : candidates.filter(
          (employee) =>
            employee.full_name.toLowerCase().includes(normalizedQuery) ||
            employee.email.toLowerCase().includes(normalizedQuery) ||
            (employee.tab_number ?? "").toLowerCase().includes(normalizedQuery),
        );

  const selectedEmployee = candidates.find((employee) => employee.id === selectedEmployeeId);

  const toggleRole = (roleId: number) => {
    setFormError(undefined);
    setSelectedRoleIds((current) =>
      current.includes(roleId)
        ? current.filter((id) => id !== roleId)
        : [...current, roleId],
    );
  };

  const submit = async () => {
    const targetEmployeeId = editing ? editing.employee_id : selectedEmployeeId;
    if (!targetEmployeeId) {
      setFormError("Выберите сотрудника из списка");
      return;
    }
    if (selectedRoleIds.length === 0) {
      setFormError("Выберите хотя бы одну роль в группе");
      return;
    }

    setFormError(undefined);

    try {
      const updated = await setMemberRolesMutation.mutateAsync({
        groupId,
        employeeId: targetEmployeeId,
        payload: { role_ids: selectedRoleIds },
      });

      notify({
        title: editing ? "Роли участника обновлены" : "Участник добавлен",
        description: updated.full_name,
        tone: "success",
      });
      onClose();
    } catch (error) {
      setFormError(
        isApiError(error) ? error.message : "Не удалось сохранить роли участника",
      );
    }
  };

  return (
    <Modal
      open
      title={editing ? "Изменить роли в группе" : "Добавить участника"}
      description={
        editing
          ? `${editing.full_name} · отметьте одну или несколько ролей`
          : "Сотрудник может входить в несколько контрольных групп и иметь несколько ролей"
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={setMemberRolesMutation.isPending}>
            Отмена
          </Button>
          <Button
            onClick={() => {
              void submit();
            }}
            disabled={setMemberRolesMutation.isPending}
          >
            {setMemberRolesMutation.isPending
              ? "Сохранение..."
              : editing
                ? "Сохранить"
                : "Добавить"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 pb-2">
        {formError ? (
          <p
            role="alert"
            className="rounded-control border border-danger/30 bg-danger/5 px-3 py-2 text-caption text-danger"
          >
            {formError}
          </p>
        ) : null}

        {editing ? (
          <div>
            <p className="text-[11.5px] leading-[14px] font-medium text-ink-soft">Сотрудник</p>
            <p className="mt-1.5 text-[13px] leading-4 font-semibold text-ink">
              {editing.full_name}
            </p>
            <p className="mt-0.5 text-[11px] leading-[14px] text-muted">{editing.email}</p>
          </div>
        ) : (
          <div ref={listRef}>
            <Input
              label="Сотрудник"
              required
              autoComplete="off"
              placeholder={
                employeesQuery.isPending
                  ? "Загрузка сотрудников..."
                  : "Начните вводить ФИО, email или табельный"
              }
              icon={<Search aria-hidden size={14} strokeWidth={1.5} />}
              value={query}
              onFocus={() => setListOpen(true)}
              onClick={() => setListOpen(true)}
              onChange={(event) => {
                setQuery(event.target.value);
                setSelectedEmployeeId(null);
                setListOpen(true);
                setFormError(undefined);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") setListOpen(false);
              }}
            />

            {employeesQuery.isError ? (
              <p className="mt-1.5 text-micro text-danger">
                Не удалось загрузить список сотрудников
              </p>
            ) : null}

            <div
              aria-hidden={!listOpen}
              className={cn(
                "grid transition-[grid-template-rows,opacity] duration-200 ease-out",
                listOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
              )}
            >
              <div className="min-h-0 overflow-hidden">
                <div
                  className={cn(
                    "scrollbar-subtle mt-1.5 max-h-[180px] overflow-y-auto rounded-control border border-line bg-surface py-1",
                    !listOpen && "pointer-events-none",
                  )}
                >
                  {employeesQuery.isPending ? (
                    <p className="px-3.5 py-2.5 text-[12px] leading-4 text-muted">
                      Загрузка сотрудников...
                    </p>
                  ) : filteredCandidates.length > 0 ? (
                    filteredCandidates.map((employee) => (
                      <button
                        key={employee.id}
                        type="button"
                        tabIndex={listOpen ? 0 : -1}
                        onClick={() => {
                          setSelectedEmployeeId(employee.id);
                          setQuery(
                            employee.tab_number
                              ? `${employee.full_name} · ${employee.tab_number}`
                              : employee.full_name,
                          );
                          setListOpen(false);
                          setFormError(undefined);
                        }}
                        className={cn(
                          "flex h-9 w-full items-center justify-between gap-3 px-3.5 text-left hover:bg-surface-soft",
                          employee.id === selectedEmployeeId && "bg-surface-soft",
                        )}
                      >
                        <span className="truncate text-[13px] leading-4 text-ink">
                          {employee.full_name}
                        </span>
                        <span className="shrink-0 text-[11.5px] leading-[14px] text-faint">
                          {employee.tab_number ?? employee.email}
                        </span>
                      </button>
                    ))
                  ) : (
                    <p className="px-3.5 py-2.5 text-[12px] leading-4 text-muted">
                      {candidates.length === 0
                        ? "Все активные сотрудники уже добавлены в группу"
                        : "Сотрудник не найден"}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {selectedEmployee ? (
              <p className="mt-1.5 text-micro text-muted">
                Выбран: {selectedEmployee.full_name}
                {selectedEmployee.tab_number ? ` · табельный ${selectedEmployee.tab_number}` : ""}
              </p>
            ) : null}
          </div>
        )}

        <fieldset className="flex flex-col gap-2">
          <legend className="text-caption font-medium text-ink-soft">
            Роли в группе <span className="text-accent-deep">*</span>
          </legend>

          {roles.length === 0 ? (
            <p className="text-[12px] leading-4 text-muted">
              Нет доступных ролей. Сначала создайте роль в справочнике.
            </p>
          ) : (
            <div className="flex max-h-[220px] flex-col gap-2 overflow-y-auto">
              {roles.map((role) => {
                const checked = selectedRoleIds.includes(role.id);
                return (
                  <label
                    key={role.id}
                    className={cn(
                      "flex cursor-pointer items-center gap-2.5 rounded-control border px-3 py-2 transition-colors",
                      checked
                        ? "border-accent bg-accent-soft"
                        : "border-line bg-surface hover:bg-surface-soft",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleRole(role.id)}
                      className="h-4 w-4 rounded border-line accent-ink"
                    />
                    <span
                      aria-hidden
                      className="h-2.5 w-2.5 shrink-0 rounded-pill border border-line-soft"
                      style={{ backgroundColor: role.color }}
                    />
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-ink">
                      {role.name}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </fieldset>
      </div>
    </Modal>
  );
}
