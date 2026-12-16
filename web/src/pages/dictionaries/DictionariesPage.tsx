import { useMemo, useState } from "react";

import { useToast } from "@/app/providers/useToast";
import {
  DepartmentFormCard,
  DepartmentsListCard,
  DictionariesTabs,
  PositionFormCard,
  PositionsListCard,
  RoleFormCard,
  RolesListCard,
  type DepartmentFormValues,
  type DictionaryTab,
  type PositionFormValues,
  type RoleFormValues,
} from "@/features/dictionaries";
import {
  mockDepartmentRecords,
  mockPositions,
  mockRoles,
  type DepartmentRecord,
  type PositionRecord,
  type RoleRecord,
} from "@/mocks/dictionaries";
import { Button } from "@/shared/ui";

const NEW_ROLE: RoleFormValues = { id: null, name: "", colorKey: "accent", active: true };
const NEW_DEPARTMENT: DepartmentFormValues = { id: null, name: "", parentId: "", active: true };
const NEW_POSITION: PositionFormValues = { id: null, name: "", active: true };

const ADD_LABEL: Record<DictionaryTab, string> = {
  roles: "Добавить роль",
  departments: "Добавить подразделение",
  positions: "Добавить должность",
};

/**
 * A4 · Заполнение справочников (`/admin/dictionaries`).
 * Макет FigCraft: слева карточка списка 1010 px, справа панель редактирования 506 px,
 * сверху сегментированный переключатель «Роли в команде / Подразделения / Должности».
 */
export function DictionariesPage() {
  const { notify } = useToast();
  const [tab, setTab] = useState<DictionaryTab>("roles");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState(0);

  const [roles, setRoles] = useState<RoleRecord[]>(mockRoles);
  const [departments, setDepartments] = useState<DepartmentRecord[]>(mockDepartmentRecords);
  const [positions, setPositions] = useState<PositionRecord[]>(mockPositions);

  const [roleForm, setRoleForm] = useState<RoleFormValues>(NEW_ROLE);
  const [roleError, setRoleError] = useState<string>();
  const [departmentForm, setDepartmentForm] = useState<DepartmentFormValues>(NEW_DEPARTMENT);
  const [departmentError, setDepartmentError] = useState<string>();
  const [positionForm, setPositionForm] = useState<PositionFormValues>(NEW_POSITION);
  const [positionError, setPositionError] = useState<string>();

  const normalizedQuery = query.trim().toLowerCase();

  const filteredRoles = useMemo(
    () =>
      normalizedQuery
        ? roles.filter((role) => role.name.toLowerCase().includes(normalizedQuery))
        : roles,
    [roles, normalizedQuery],
  );
  const filteredDepartments = useMemo(
    () =>
      normalizedQuery
        ? departments.filter((item) => item.name.toLowerCase().includes(normalizedQuery))
        : departments,
    [departments, normalizedQuery],
  );
  const filteredPositions = useMemo(
    () =>
      normalizedQuery
        ? positions.filter((item) => item.name.toLowerCase().includes(normalizedQuery))
        : positions,
    [positions, normalizedQuery],
  );

  const changeTab = (next: DictionaryTab) => {
    setTab(next);
    setQuery("");
    setSelectedId(null);
    setRoleForm(NEW_ROLE);
    setRoleError(undefined);
    setDepartmentForm(NEW_DEPARTMENT);
    setDepartmentError(undefined);
    setPositionForm(NEW_POSITION);
    setPositionError(undefined);
  };

  const startNew = () => {
    setSelectedId(null);
    if (tab === "roles") {
      setRoleForm(NEW_ROLE);
      setRoleError(undefined);
    } else if (tab === "departments") {
      setDepartmentForm(NEW_DEPARTMENT);
      setDepartmentError(undefined);
    } else {
      setPositionForm(NEW_POSITION);
      setPositionError(undefined);
    }
    setFocusKey((current) => current + 1);
  };

  // --- Роли ---
  const editRole = (role: RoleRecord) => {
    setSelectedId(role.id);
    setRoleError(undefined);
    setRoleForm({
      id: role.id,
      name: role.name,
      colorKey: role.colorKey,
      active: role.status === "active",
    });
  };

  const toggleRoleArchive = (role: RoleRecord) => {
    const nextStatus = role.status === "active" ? "archived" : "active";
    setRoles((current) =>
      current.map((item) => (item.id === role.id ? { ...item, status: nextStatus } : item)),
    );
    notify({
      title: nextStatus === "archived" ? "Роль перенесена в архив" : "Роль возвращена из архива",
      description: role.name,
      tone: "success",
    });
  };

  const deleteRole = (role: RoleRecord) => {
    if (role.groups > 0) {
      setRoles((current) =>
        current.map((item) =>
          item.id === role.id ? { ...item, status: "archived" } : item,
        ),
      );
      notify({
        title: "Роль используется в группах",
        description: `${role.name} переведена в архив — удаление недоступно`,
        tone: "info",
      });
      return;
    }
    setRoles((current) => current.filter((item) => item.id !== role.id));
    if (selectedId === role.id) startNew();
    notify({ title: "Роль удалена", description: role.name, tone: "success" });
  };

  const submitRole = () => {
    const name = roleForm.name.trim();
    if (!name) {
      setRoleError("Укажите название роли");
      return;
    }
    const duplicate = roles.some(
      (role) => role.id !== roleForm.id && role.name.toLowerCase() === name.toLowerCase(),
    );
    if (duplicate) {
      setRoleError("Роль с таким названием уже есть");
      return;
    }
    setRoleError(undefined);

    if (roleForm.id) {
      setRoles((current) =>
        current.map((role) =>
          role.id === roleForm.id
            ? {
                ...role,
                name,
                colorKey: roleForm.colorKey,
                status: roleForm.active ? "active" : "archived",
              }
            : role,
        ),
      );
      notify({ title: "Роль обновлена", description: name, tone: "success" });
    } else {
      setRoles((current) => [
        ...current,
        {
          id: `role-${Date.now()}`,
          name,
          colorKey: roleForm.colorKey,
          groups: 0,
          status: roleForm.active ? "active" : "archived",
        },
      ]);
      notify({ title: "Роль добавлена", description: name, tone: "success" });
    }
    setSelectedId(null);
    setRoleForm(NEW_ROLE);
  };

  // --- Подразделения ---
  const editDepartment = (department: DepartmentRecord) => {
    setSelectedId(department.id);
    setDepartmentError(undefined);
    setDepartmentForm({
      id: department.id,
      name: department.name,
      parentId: department.parentId ?? "",
      active: department.status === "active",
    });
  };

  const toggleDepartmentArchive = (department: DepartmentRecord) => {
    const nextStatus = department.status === "active" ? "archived" : "active";
    setDepartments((current) =>
      current.map((item) =>
        item.id === department.id ? { ...item, status: nextStatus } : item,
      ),
    );
    notify({
      title:
        nextStatus === "archived" ? "Подразделение в архиве" : "Подразделение восстановлено",
      description: department.name,
      tone: "success",
    });
  };

  const deleteDepartment = (department: DepartmentRecord) => {
    if (department.employees > 0) {
      setDepartments((current) =>
        current.map((item) =>
          item.id === department.id ? { ...item, status: "archived" } : item,
        ),
      );
      notify({
        title: "Подразделение используется",
        description: `${department.name} переведено в архив — удаление недоступно`,
        tone: "info",
      });
      return;
    }
    setDepartments((current) => current.filter((item) => item.id !== department.id));
    if (selectedId === department.id) startNew();
    notify({ title: "Подразделение удалено", description: department.name, tone: "success" });
  };

  const submitDepartment = () => {
    const name = departmentForm.name.trim();
    if (!name) {
      setDepartmentError("Укажите название подразделения");
      return;
    }
    const duplicate = departments.some(
      (item) => item.id !== departmentForm.id && item.name.toLowerCase() === name.toLowerCase(),
    );
    if (duplicate) {
      setDepartmentError("Подразделение с таким названием уже есть");
      return;
    }
    if (departmentForm.parentId && departmentForm.parentId === departmentForm.id) {
      setDepartmentError("Подразделение не может быть родителем само себе");
      return;
    }
    setDepartmentError(undefined);

    if (departmentForm.id) {
      setDepartments((current) =>
        current.map((item) =>
          item.id === departmentForm.id
            ? {
                ...item,
                name,
                parentId: departmentForm.parentId || null,
                status: departmentForm.active ? "active" : "archived",
              }
            : item,
        ),
      );
      notify({ title: "Подразделение обновлено", description: name, tone: "success" });
    } else {
      setDepartments((current) => [
        ...current,
        {
          id: `d-${Date.now()}`,
          name,
          parentId: departmentForm.parentId || null,
          employees: 0,
          status: departmentForm.active ? "active" : "archived",
        },
      ]);
      notify({ title: "Подразделение добавлено", description: name, tone: "success" });
    }
    setSelectedId(null);
    setDepartmentForm(NEW_DEPARTMENT);
  };

  // --- Должности ---
  const editPosition = (position: PositionRecord) => {
    setSelectedId(position.id);
    setPositionError(undefined);
    setPositionForm({
      id: position.id,
      name: position.name,
      active: position.status === "active",
    });
  };

  const togglePositionArchive = (position: PositionRecord) => {
    const nextStatus = position.status === "active" ? "archived" : "active";
    setPositions((current) =>
      current.map((item) => (item.id === position.id ? { ...item, status: nextStatus } : item)),
    );
    notify({
      title: nextStatus === "archived" ? "Должность в архиве" : "Должность восстановлена",
      description: position.name,
      tone: "success",
    });
  };

  const deletePosition = (position: PositionRecord) => {
    if (position.employees > 0) {
      setPositions((current) =>
        current.map((item) =>
          item.id === position.id ? { ...item, status: "archived" } : item,
        ),
      );
      notify({
        title: "Должность используется",
        description: `${position.name} переведена в архив — удаление недоступно`,
        tone: "info",
      });
      return;
    }
    setPositions((current) => current.filter((item) => item.id !== position.id));
    if (selectedId === position.id) startNew();
    notify({ title: "Должность удалена", description: position.name, tone: "success" });
  };

  const submitPosition = () => {
    const name = positionForm.name.trim();
    if (!name) {
      setPositionError("Укажите название должности");
      return;
    }
    const duplicate = positions.some(
      (item) => item.id !== positionForm.id && item.name.toLowerCase() === name.toLowerCase(),
    );
    if (duplicate) {
      setPositionError("Должность с таким названием уже есть");
      return;
    }
    setPositionError(undefined);

    if (positionForm.id) {
      setPositions((current) =>
        current.map((item) =>
          item.id === positionForm.id
            ? { ...item, name, status: positionForm.active ? "active" : "archived" }
            : item,
        ),
      );
      notify({ title: "Должность обновлена", description: name, tone: "success" });
    } else {
      setPositions((current) => [
        ...current,
        {
          id: `p-${Date.now()}`,
          name,
          employees: 0,
          status: positionForm.active ? "active" : "archived",
        },
      ]);
      notify({ title: "Должность добавлена", description: name, tone: "success" });
    }
    setSelectedId(null);
    setPositionForm(NEW_POSITION);
  };

  const selectedRole = roles.find((role) => role.id === roleForm.id);
  const selectedDepartment = departments.find((item) => item.id === departmentForm.id);
  const selectedPosition = positions.find((item) => item.id === positionForm.id);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">Справочники</h1>
          <p className="mt-2 text-body text-muted">
            Роли в команде · подразделения · должности
          </p>
        </div>

        <Button onClick={startNew}>{ADD_LABEL[tab]}</Button>
      </header>

      <div className="mt-4 shrink-0">
        <DictionariesTabs value={tab} onChange={changeTab} />
      </div>

      <div className="mt-4 grid min-h-0 flex-1 gap-5 xl:grid-cols-[minmax(0,1010px)_506px]">
        {tab === "roles" ? (
          <>
            <RolesListCard
              roles={filteredRoles}
              total={roles.length}
              query={query}
              onQueryChange={setQuery}
              selectedId={selectedId}
              onEdit={editRole}
              onToggleArchive={toggleRoleArchive}
              onDelete={deleteRole}
            />
            <RoleFormCard
              values={roleForm}
              usedGroups={selectedRole?.groups ?? 0}
              error={roleError}
              focusKey={focusKey}
              onChange={(patch) => setRoleForm((current) => ({ ...current, ...patch }))}
              onSubmit={submitRole}
            />
          </>
        ) : null}

        {tab === "departments" ? (
          <>
            <DepartmentsListCard
              departments={filteredDepartments}
              allDepartments={departments}
              total={departments.length}
              query={query}
              onQueryChange={setQuery}
              selectedId={selectedId}
              onEdit={editDepartment}
              onToggleArchive={toggleDepartmentArchive}
              onDelete={deleteDepartment}
            />
            <DepartmentFormCard
              values={departmentForm}
              departments={departments}
              usedEmployees={selectedDepartment?.employees ?? 0}
              error={departmentError}
              focusKey={focusKey}
              onChange={(patch) =>
                setDepartmentForm((current) => ({ ...current, ...patch }))
              }
              onSubmit={submitDepartment}
            />
          </>
        ) : null}

        {tab === "positions" ? (
          <>
            <PositionsListCard
              positions={filteredPositions}
              total={positions.length}
              query={query}
              onQueryChange={setQuery}
              selectedId={selectedId}
              onEdit={editPosition}
              onToggleArchive={togglePositionArchive}
              onDelete={deletePosition}
            />
            <PositionFormCard
              values={positionForm}
              usedEmployees={selectedPosition?.employees ?? 0}
              error={positionError}
              focusKey={focusKey}
              onChange={(patch) => setPositionForm((current) => ({ ...current, ...patch }))}
              onSubmit={submitPosition}
            />
          </>
        ) : null}
      </div>
    </div>
  );
}
