import { Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { mockGroupRoles, type GroupMember } from "@/mocks/groups";
import { mockEmployees } from "@/mocks/employees";
import { cn } from "@/shared/lib/cn";
import { Button, Input, Modal, Select } from "@/shared/ui";

type AddMemberModalProps = {
  /** Режим «Сменить роль»: сотрудник зафиксирован, меняется только роль. */
  editing: GroupMember | null;
  members: GroupMember[];
  onClose: () => void;
  onAdd: (employeeId: string, roleId: string) => void;
  onChangeRole: (memberId: string, roleId: string) => void;
};

/**
 * Модалка A5 «Добавить участника»: поиск сотрудника по ФИО или табельному номеру
 * (поле с выпадающим списком) и роль в команде. Один и тот же сотрудник не может
 * дважды занимать одну роль. Монтируется заново на каждое открытие (родитель задаёт `key`).
 */
export function AddMemberModal({
  editing,
  members,
  onClose,
  onAdd,
  onChangeRole,
}: AddMemberModalProps) {
  const candidates = useMemo(
    () => mockEmployees.filter((employee) => employee.status === "active"),
    [],
  );

  const [query, setQuery] = useState("");
  const [employeeId, setEmployeeId] = useState(editing?.employeeId ?? "");
  const [listOpen, setListOpen] = useState(false);
  const [roleId, setRoleId] = useState(editing?.roleId ?? "");
  const [error, setError] = useState<string>();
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
  // После выбора сотрудника в поле лежит «ФИО · табельный» — при повторном фокусе
  // показываем весь список, а не фильтруем по этой строке.
  const filtered =
    employeeId || !normalizedQuery
      ? candidates
      : candidates.filter(
          (employee) =>
            employee.fullName.toLowerCase().includes(normalizedQuery) ||
            employee.personnelNumber.includes(normalizedQuery),
        );

  const selectedEmployee = candidates.find((employee) => employee.id === employeeId);

  const submit = () => {
    if (!roleId || (!editing && !employeeId)) {
      setError(!employeeId && !editing ? "Выберите сотрудника из списка" : "Выберите роль в команде");
      return;
    }

    if (editing) {
      const duplicate = members.some(
        (member) =>
          member.id !== editing.id &&
          member.employeeId === editing.employeeId &&
          member.roleId === roleId,
      );
      if (duplicate) {
        setError("Сотрудник уже назначен на эту роль в группе");
        return;
      }
      onChangeRole(editing.id, roleId);
      onClose();
      return;
    }

    const duplicate = members.some(
      (member) => member.employeeId === employeeId && member.roleId === roleId,
    );
    if (duplicate) {
      setError("Сотрудник уже назначен на эту роль в группе");
      return;
    }

    onAdd(employeeId, roleId);
    onClose();
  };

  return (
    <Modal
      open
      title={editing ? "Сменить роль в группе" : "Добавить участника"}
      description={
        editing
          ? `${editing.fullName} · выберите новую роль`
          : "Сотрудник может входить в несколько контрольных групп"
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Отмена
          </Button>
          <Button onClick={submit}>{editing ? "Сохранить" : "Добавить"}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 pb-2">
        {editing ? (
          <div>
            <p className="text-[11.5px] leading-[14px] font-medium text-ink-soft">Сотрудник</p>
            <p className="mt-1.5 text-[13px] leading-4 font-semibold text-ink">
              {editing.fullName}
            </p>
          </div>
        ) : (
          <div ref={listRef}>
            <Input
              label="Сотрудник"
              required
              autoComplete="off"
              placeholder="Начните вводить ФИО или табельный"
              icon={<Search aria-hidden size={14} strokeWidth={1.5} />}
              value={query}
              onFocus={() => setListOpen(true)}
              onClick={() => setListOpen(true)}
              onChange={(event) => {
                setQuery(event.target.value);
                setEmployeeId("");
                setListOpen(true);
                setError(undefined);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") setListOpen(false);
              }}
            />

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
                  {filtered.length > 0 ? (
                    filtered.map((employee) => (
                      <button
                        key={employee.id}
                        type="button"
                        tabIndex={listOpen ? 0 : -1}
                        onClick={() => {
                          setEmployeeId(employee.id);
                          setQuery(`${employee.fullName} · ${employee.personnelNumber}`);
                          setListOpen(false);
                          setError(undefined);
                        }}
                        className={cn(
                          "flex h-9 w-full items-center justify-between gap-3 px-3.5 text-left hover:bg-surface-soft",
                          employee.id === employeeId && "bg-surface-soft",
                        )}
                      >
                        <span className="truncate text-[13px] leading-4 text-ink">
                          {employee.fullName}
                        </span>
                        <span className="shrink-0 text-[11.5px] leading-[14px] text-faint">
                          {employee.personnelNumber}
                        </span>
                      </button>
                    ))
                  ) : (
                    <p className="px-3.5 py-2.5 text-[12px] leading-4 text-muted">
                      Сотрудник не найден
                    </p>
                  )}
                </div>
              </div>
            </div>

            {selectedEmployee ? (
              <p className="mt-1.5 text-micro text-muted">
                Выбран: {selectedEmployee.fullName} · табельный {selectedEmployee.personnelNumber}
              </p>
            ) : null}
          </div>
        )}

        <Select
          label="Роль в команде"
          required
          value={roleId}
          error={error}
          onChange={(event) => {
            setRoleId(event.target.value);
            setError(undefined);
          }}
        >
          <option value="">Выберите роль</option>
          {mockGroupRoles.map((role) => (
            <option key={role.id} value={role.id}>
              {role.name}
            </option>
          ))}
        </Select>
      </div>
    </Modal>
  );
}
