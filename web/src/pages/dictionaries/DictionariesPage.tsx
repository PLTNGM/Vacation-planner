import { useMemo, useState } from "react";

import { useAuth } from "@/app/providers/useAuth";
import { useToast } from "@/app/providers/useToast";
import {
  DEFAULT_ROLE_COLOR,
  useCreateRoleMutation,
  useDeleteRoleMutation,
  useRolesQuery,
  useUpdateRoleMutation,
} from "@/entities/role";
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
  type RoleFormFieldErrors,
  type RoleFormValues,
} from "@/features/dictionaries";
import {
  mockDepartmentRecords,
  mockPositions,
  type DepartmentRecord,
  type PositionRecord,
} from "@/mocks/dictionaries";
import { applyFormApiError, isApiError, pickFieldErrors } from "@/shared/api/errors";
import type { RoleResponse } from "@/shared/api/types";
import { Button, ConfirmModal } from "@/shared/ui";

const NEW_ROLE: RoleFormValues = {
  id: null,
  name: "",
  description: "",
  color: DEFAULT_ROLE_COLOR,
};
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
 * Роли работают через API `/api/v1/roles`; подразделения и должности пока на моках.
 */
export function DictionariesPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const isAdmin = user?.systemRole === "admin";

  const [tab, setTab] = useState<DictionaryTab>("roles");
  const [query, setQuery] = useState("");
  const [selectedRoleId, setSelectedRoleId] = useState<number | null>(null);
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState(0);

  const [roleForm, setRoleForm] = useState<RoleFormValues>(NEW_ROLE);
  const [roleError, setRoleError] = useState<string>();
  const [roleFieldErrors, setRoleFieldErrors] = useState<RoleFormFieldErrors>({});
  const [roleToDelete, setRoleToDelete] = useState<RoleResponse | null>(null);

  const [departments, setDepartments] = useState<DepartmentRecord[]>(mockDepartmentRecords);
  const [departmentForm, setDepartmentForm] = useState<DepartmentFormValues>(NEW_DEPARTMENT);
  const [departmentError, setDepartmentError] = useState<string>();

  const [positions, setPositions] = useState<PositionRecord[]>(mockPositions);
  const [positionForm, setPositionForm] = useState<PositionFormValues>(NEW_POSITION);
  const [positionError, setPositionError] = useState<string>();

  const rolesQuery = useRolesQuery();
  const createRoleMutation = useCreateRoleMutation();
  const updateRoleMutation = useUpdateRoleMutation();
  const deleteRoleMutation = useDeleteRoleMutation();

  const roles = useMemo(() => rolesQuery.data ?? [], [rolesQuery.data]);
  const normalizedQuery = query.trim().toLowerCase();

  const filteredRoles = useMemo(
    () =>
      normalizedQuery
        ? roles.filter(
            (role) =>
              role.name.toLowerCase().includes(normalizedQuery) ||
              (role.description?.toLowerCase().includes(normalizedQuery) ?? false),
          )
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

  const resetRoleForm = () => {
    setSelectedRoleId(null);
    setRoleForm(NEW_ROLE);
    setRoleError(undefined);
    setRoleFieldErrors({});
  };

  const changeTab = (next: DictionaryTab) => {
    setTab(next);
    setQuery("");
    setSelectedRoleId(null);
    setSelectedRecordId(null);
    setFocusKey(0);
    resetRoleForm();
    setDepartmentForm(NEW_DEPARTMENT);
    setDepartmentError(undefined);
    setPositionForm(NEW_POSITION);
    setPositionError(undefined);
  };

  const startNew = () => {
    if (tab === "roles") {
      resetRoleForm();
    } else {
      setSelectedRecordId(null);
      if (tab === "departments") {
        setDepartmentForm(NEW_DEPARTMENT);
        setDepartmentError(undefined);
      } else {
        setPositionForm(NEW_POSITION);
        setPositionError(undefined);
      }
    }
    setFocusKey((current) => current + 1);
  };

  // --- Роли (API) ---
  const editRole = (role: RoleResponse) => {
    if (!isAdmin) return;
    setSelectedRoleId(role.id);
    setRoleError(undefined);
    setRoleFieldErrors({});
    setRoleForm({
      id: role.id,
      name: role.name,
      description: role.description ?? "",
      color: role.color.toUpperCase(),
    });
  };

  const handleConfirmDeleteRole = async () => {
    if (!roleToDelete) return;
    const target = roleToDelete;
    try {
      await deleteRoleMutation.mutateAsync(target.id);
      if (selectedRoleId === target.id) {
        resetRoleForm();
      }
      setRoleToDelete(null);
      notify({ title: "Роль удалена", description: target.name, tone: "success" });
    } catch (error) {
      setRoleToDelete(null);
      if (isApiError(error) && error.status === 409) {
        notify({
          title: "Нельзя удалить роль",
          description:
            error.message ||
            "Роль назначена участникам контрольных групп — сначала снимите её в группах",
          tone: "error",
        });
        return;
      }
      notify({
        title: "Не удалось удалить роль",
        description: isApiError(error) ? error.message : "Попробуйте повторить позже",
        tone: "error",
      });
    }
  };

  const submitRole = async () => {
    const name = roleForm.name.trim();
    const description = roleForm.description.trim();
    const color = roleForm.color.trim().toUpperCase();

    const nextFieldErrors: RoleFormFieldErrors = {};
    if (!name) {
      nextFieldErrors.name = "Укажите название роли";
    } else if (name.length > 100) {
      nextFieldErrors.name = "Название не должно превышать 100 символов";
    }

    if (description.length > 255) {
      nextFieldErrors.description = "Описание не должно превышать 255 символов";
    }

    if (!/^#[0-9A-F]{6}$/.test(color)) {
      nextFieldErrors.color = "Выберите корректный HEX-цвет";
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setRoleFieldErrors(nextFieldErrors);
      setRoleError(undefined);
      return;
    }

    setRoleFieldErrors({});
    setRoleError(undefined);

    try {
      if (roleForm.id !== null) {
        await updateRoleMutation.mutateAsync({
          roleId: roleForm.id,
          payload: {
            name,
            description: description || null,
            color,
          },
        });
        notify({ title: "Роль обновлена", description: name, tone: "success" });
      } else {
        await createRoleMutation.mutateAsync({
          name,
          description: description || null,
          color,
        });
        notify({ title: "Роль добавлена", description: name, tone: "success" });
      }
      resetRoleForm();
    } catch (error) {
      applyFormApiError(error, {
        fallbackMessage: "Не удалось сохранить роль",
        onFieldErrors: (serverFields) => {
          const { mapped, hasAny } = pickFieldErrors(serverFields, [
            "name",
            "description",
            "color",
          ] as const);
          setRoleFieldErrors(mapped);
          return hasAny;
        },
        onFormError: setRoleError,
      });
    }
  };

  // --- Подразделения (мок) ---
  const editDepartment = (department: DepartmentRecord) => {
    if (!isAdmin) return;
    setSelectedRecordId(department.id);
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
    if (selectedRecordId === department.id) {
      setSelectedRecordId(null);
      setDepartmentForm(NEW_DEPARTMENT);
    }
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
    setSelectedRecordId(null);
    setDepartmentForm(NEW_DEPARTMENT);
  };

  // --- Должности (мок) ---
  const editPosition = (position: PositionRecord) => {
    if (!isAdmin) return;
    setSelectedRecordId(position.id);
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
    if (selectedRecordId === position.id) {
      setSelectedRecordId(null);
      setPositionForm(NEW_POSITION);
    }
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
    setSelectedRecordId(null);
    setPositionForm(NEW_POSITION);
  };

  const selectedDepartment = departments.find((item) => item.id === departmentForm.id);
  const selectedPosition = positions.find((item) => item.id === positionForm.id);

  const isSubmitting = createRoleMutation.isPending || updateRoleMutation.isPending;
  const loadErrorMessage = isApiError(rolesQuery.error) ? rolesQuery.error.message : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">Справочники</h1>
          <p className="mt-2 text-body text-muted">
            Роли в команде · подразделения · должности
          </p>
        </div>

        {isAdmin ? <Button onClick={startNew}>{ADD_LABEL[tab]}</Button> : null}
      </header>

      <div className="mt-4 shrink-0">
        <DictionariesTabs value={tab} onChange={changeTab} />
      </div>

      <div
        className={
          isAdmin
            ? "mt-4 grid min-h-0 flex-1 gap-5 xl:grid-cols-[minmax(0,1010px)_506px]"
            : "mt-4 grid min-h-0 flex-1 grid-cols-1 gap-5"
        }
      >
        {tab === "roles" ? (
          <>
            <RolesListCard
              roles={filteredRoles}
              total={roles.length}
              query={query}
              onQueryChange={setQuery}
              selectedId={selectedRoleId}
              isLoading={rolesQuery.isPending}
              isError={rolesQuery.isError}
              errorMessage={loadErrorMessage}
              onRetry={() => {
                void rolesQuery.refetch();
              }}
              canManage={isAdmin}
              onEdit={editRole}
              onDelete={(role) => setRoleToDelete(role)}
            />

            {isAdmin ? (
              <RoleFormCard
                values={roleForm}
                error={roleError}
                fieldErrors={roleFieldErrors}
                isSubmitting={isSubmitting}
                focusKey={focusKey}
                onChange={(patch) => {
                  setRoleForm((current) => ({ ...current, ...patch }));
                  if (
                    patch.name !== undefined ||
                    patch.description !== undefined ||
                    patch.color !== undefined
                  ) {
                    setRoleError(undefined);
                    setRoleFieldErrors((current) => ({
                      ...current,
                      ...(patch.name !== undefined ? { name: undefined } : {}),
                      ...(patch.description !== undefined ? { description: undefined } : {}),
                      ...(patch.color !== undefined ? { color: undefined } : {}),
                    }));
                  }
                }}
                onCancelEdit={resetRoleForm}
                onSubmit={() => {
                  void submitRole();
                }}
              />
            ) : null}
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
              selectedId={selectedRecordId}
              canManage={isAdmin}
              onEdit={editDepartment}
              onToggleArchive={toggleDepartmentArchive}
              onDelete={deleteDepartment}
            />
            {isAdmin ? (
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
            ) : null}
          </>
        ) : null}

        {tab === "positions" ? (
          <>
            <PositionsListCard
              positions={filteredPositions}
              total={positions.length}
              query={query}
              onQueryChange={setQuery}
              selectedId={selectedRecordId}
              canManage={isAdmin}
              onEdit={editPosition}
              onToggleArchive={togglePositionArchive}
              onDelete={deletePosition}
            />
            {isAdmin ? (
              <PositionFormCard
                values={positionForm}
                usedEmployees={selectedPosition?.employees ?? 0}
                error={positionError}
                focusKey={focusKey}
                onChange={(patch) => setPositionForm((current) => ({ ...current, ...patch }))}
                onSubmit={submitPosition}
              />
            ) : null}
          </>
        ) : null}
      </div>

      <ConfirmModal
        open={roleToDelete !== null}
        title="Удалить роль?"
        description={
          roleToDelete
            ? `Роль «${roleToDelete.name}» будет удалена из справочника.`
            : undefined
        }
        confirmLabel="Удалить"
        isLoading={deleteRoleMutation.isPending}
        onConfirm={handleConfirmDeleteRole}
        onCancel={() => setRoleToDelete(null)}
      />
    </div>
  );
}
