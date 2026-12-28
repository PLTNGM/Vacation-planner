import { useMemo, useState } from "react";

import { useAuth } from "@/app/providers/useAuth";
import { useToast } from "@/app/providers/useToast";
import {
  useCreateDepartmentMutation,
  useDeleteDepartmentMutation,
  useDepartmentsQuery,
  useUpdateDepartmentMutation,
} from "@/entities/department";
import {
  useCreatePositionMutation,
  useDeletePositionMutation,
  usePositionsQuery,
  useUpdatePositionMutation,
} from "@/entities/position";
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
  type DepartmentFormFieldErrors,
  type DepartmentFormValues,
  type DictionaryTab,
  type PositionFormFieldErrors,
  type PositionFormValues,
  type RoleFormFieldErrors,
  type RoleFormValues,
} from "@/features/dictionaries";
import { applyFormApiError, isApiError, pickFieldErrors } from "@/shared/api/errors";
import { isOneOf, isString, useSessionState } from "@/shared/lib/useSessionState";
import type { DepartmentResponse, PositionResponse, RoleResponse } from "@/shared/api/types";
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
 * A4 · Справочники (`/admin/dictionaries`).
 * Макет FigCraft: слева карточка списка 1010 px, справа панель редактирования 506 px,
 * сверху сегментированный переключатель «Роли в команде / Подразделения / Должности».
 * Вкладки ролей, подразделений и должностей подключены к `/api/v1/roles`,
 * `/api/v1/departments` и `/api/v1/positions`.
 */
export function DictionariesPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const isAdmin = user?.systemRole === "admin";

  const [tab, setTab] = useSessionState<DictionaryTab>(
    "vp:dictionaries:tab",
    "roles",
    isOneOf("roles", "departments", "positions"),
  );
  const [query, setQuery] = useSessionState("vp:dictionaries:query", "", isString);
  const [selectedRoleId, setSelectedRoleId] = useState<number | null>(null);
  const [selectedDepartmentId, setSelectedDepartmentId] = useState<number | null>(null);
  const [selectedPositionId, setSelectedPositionId] = useState<number | null>(null);
  const [focusKey, setFocusKey] = useState(0);

  const [roleForm, setRoleForm] = useState<RoleFormValues>(NEW_ROLE);
  const [roleError, setRoleError] = useState<string>();
  const [roleFieldErrors, setRoleFieldErrors] = useState<RoleFormFieldErrors>({});
  const [roleToDelete, setRoleToDelete] = useState<RoleResponse | null>(null);

  const [departmentForm, setDepartmentForm] = useState<DepartmentFormValues>(NEW_DEPARTMENT);
  const [departmentError, setDepartmentError] = useState<string>();
  const [departmentFieldErrors, setDepartmentFieldErrors] = useState<DepartmentFormFieldErrors>({});
  const [departmentToDelete, setDepartmentToDelete] = useState<DepartmentResponse | null>(null);

  const [positionForm, setPositionForm] = useState<PositionFormValues>(NEW_POSITION);
  const [positionError, setPositionError] = useState<string>();
  const [positionFieldErrors, setPositionFieldErrors] = useState<PositionFormFieldErrors>({});
  const [positionToDelete, setPositionToDelete] = useState<PositionResponse | null>(null);

  const rolesQuery = useRolesQuery();
  const createRoleMutation = useCreateRoleMutation();
  const updateRoleMutation = useUpdateRoleMutation();
  const deleteRoleMutation = useDeleteRoleMutation();

  const departmentsQuery = useDepartmentsQuery("all");
  const createDepartmentMutation = useCreateDepartmentMutation();
  const updateDepartmentMutation = useUpdateDepartmentMutation();
  const deleteDepartmentMutation = useDeleteDepartmentMutation();

  const positionsQuery = usePositionsQuery("all");
  const createPositionMutation = useCreatePositionMutation();
  const updatePositionMutation = useUpdatePositionMutation();
  const deletePositionMutation = useDeletePositionMutation();

  const roles = useMemo(() => rolesQuery.data ?? [], [rolesQuery.data]);
  const departments = useMemo(() => departmentsQuery.data ?? [], [departmentsQuery.data]);
  const positions = useMemo(() => positionsQuery.data ?? [], [positionsQuery.data]);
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

  const resetDepartmentForm = () => {
    setSelectedDepartmentId(null);
    setDepartmentForm(NEW_DEPARTMENT);
    setDepartmentError(undefined);
    setDepartmentFieldErrors({});
  };

  const resetPositionForm = () => {
    setSelectedPositionId(null);
    setPositionForm(NEW_POSITION);
    setPositionError(undefined);
    setPositionFieldErrors({});
  };

  const changeTab = (next: DictionaryTab) => {
    setTab(next);
    setQuery("");
    resetRoleForm();
    resetDepartmentForm();
    resetPositionForm();
  };

  const startNew = () => {
    if (tab === "roles") {
      resetRoleForm();
    } else if (tab === "departments") {
      resetDepartmentForm();
    } else {
      resetPositionForm();
    }
    setFocusKey((current) => current + 1);
  };

  const editRole = (role: RoleResponse) => {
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

  // --- Подразделения (`/api/v1/departments`) ---
  const editDepartment = (department: DepartmentResponse) => {
    setSelectedDepartmentId(department.id);
    setDepartmentError(undefined);
    setDepartmentFieldErrors({});
    setDepartmentForm({
      id: department.id,
      name: department.name,
      parentId: department.parent_id !== null ? String(department.parent_id) : "",
      active: department.is_active,
    });
  };

  const toggleDepartmentArchive = async (department: DepartmentResponse) => {
    const nextActive = !department.is_active;
    try {
      await updateDepartmentMutation.mutateAsync({
        departmentId: department.id,
        payload: { is_active: nextActive },
      });
      if (selectedDepartmentId === department.id) {
        setDepartmentForm((current) => ({ ...current, active: nextActive }));
      }
      notify({
        title: nextActive
          ? "Подразделение возвращено из архива"
          : "Подразделение перенесено в архив",
        description: department.name,
        tone: "success",
      });
    } catch (error) {
      notify({
        title: "Не удалось изменить статус подразделения",
        description: isApiError(error) ? error.message : "Попробуйте повторить позже",
        tone: "error",
      });
    }
  };

  const handleConfirmDeleteDepartment = async () => {
    if (!departmentToDelete) return;
    const target = departmentToDelete;
    try {
      await deleteDepartmentMutation.mutateAsync(target.id);
      if (selectedDepartmentId === target.id) {
        resetDepartmentForm();
      }
      setDepartmentToDelete(null);
      notify({ title: "Подразделение удалено", description: target.name, tone: "success" });
    } catch (error) {
      setDepartmentToDelete(null);
      if (isApiError(error) && error.status === 409) {
        notify({
          title: "Нельзя удалить подразделение",
          description: error.message || "Подразделение используется — переведите его в архив",
          tone: "error",
        });
        return;
      }
      notify({
        title: "Не удалось удалить подразделение",
        description: isApiError(error) ? error.message : "Попробуйте повторить позже",
        tone: "error",
      });
    }
  };

  const deleteDepartment = async (department: DepartmentResponse) => {
    if (department.employees_count > 0) {
      if (!department.is_active) {
        notify({
          title: "Нельзя удалить подразделение",
          description: `В «${department.name}» числятся ${department.employees_count} сотрудников`,
          tone: "info",
        });
        return;
      }
      try {
        await updateDepartmentMutation.mutateAsync({
          departmentId: department.id,
          payload: { is_active: false },
        });
        if (selectedDepartmentId === department.id) {
          setDepartmentForm((current) => ({ ...current, active: false }));
        }
        notify({
          title: "Подразделение перенесено в архив",
          description: `В «${department.name}» числятся ${department.employees_count} сотрудников`,
          tone: "info",
        });
      } catch (error) {
        notify({
          title: "Не удалось перенести подразделение в архив",
          description: isApiError(error) ? error.message : "Попробуйте повторить позже",
          tone: "error",
        });
      }
      return;
    }

    if (department.children_count > 0) {
      try {
        await deleteDepartmentMutation.mutateAsync(department.id);
      } catch (error) {
        notify({
          title: "Нельзя удалить подразделение",
          description: isApiError(error)
            ? error.message
            : `У «${department.name}» есть дочерние подразделения`,
          tone: "error",
        });
      }
      return;
    }

    setDepartmentToDelete(department);
  };

  const submitDepartment = async () => {
    const name = departmentForm.name.trim();
    const nextFieldErrors: DepartmentFormFieldErrors = {};

    if (!name) {
      nextFieldErrors.name = "Укажите название подразделения";
    } else if (name.length > 150) {
      nextFieldErrors.name = "Название не должно превышать 150 символов";
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setDepartmentFieldErrors(nextFieldErrors);
      setDepartmentError(undefined);
      return;
    }

    setDepartmentFieldErrors({});
    setDepartmentError(undefined);

    const parentId = departmentForm.parentId ? Number(departmentForm.parentId) : null;

    try {
      if (departmentForm.id !== null) {
        await updateDepartmentMutation.mutateAsync({
          departmentId: departmentForm.id,
          payload: {
            name,
            parent_id: parentId,
            is_active: departmentForm.active,
          },
        });
        notify({ title: "Подразделение обновлено", description: name, tone: "success" });
      } else {
        await createDepartmentMutation.mutateAsync({
          name,
          parent_id: parentId,
          is_active: departmentForm.active,
        });
        notify({ title: "Подразделение добавлено", description: name, tone: "success" });
      }
      resetDepartmentForm();
    } catch (error) {
      applyFormApiError(error, {
        fallbackMessage: "Не удалось сохранить подразделение",
        onFieldErrors: (serverFields) => {
          const { mapped, hasAny } = pickFieldErrors(serverFields, [
            "name",
            "parent_id",
          ] as const);
          setDepartmentFieldErrors(mapped);
          return hasAny;
        },
        onFormError: setDepartmentError,
      });
    }
  };

  // --- Должности (`/api/v1/positions`) ---
  const editPosition = (position: PositionResponse) => {
    setSelectedPositionId(position.id);
    setPositionError(undefined);
    setPositionFieldErrors({});
    setPositionForm({
      id: position.id,
      name: position.name,
      active: position.is_active,
    });
  };

  const togglePositionArchive = async (position: PositionResponse) => {
    const nextActive = !position.is_active;
    try {
      await updatePositionMutation.mutateAsync({
        positionId: position.id,
        payload: { is_active: nextActive },
      });
      if (selectedPositionId === position.id) {
        setPositionForm((current) => ({ ...current, active: nextActive }));
      }
      notify({
        title: nextActive ? "Должность возвращена из архива" : "Должность перенесена в архив",
        description: position.name,
        tone: "success",
      });
    } catch (error) {
      notify({
        title: "Не удалось изменить статус должности",
        description: isApiError(error) ? error.message : "Попробуйте повторить позже",
        tone: "error",
      });
    }
  };

  const handleConfirmDeletePosition = async () => {
    if (!positionToDelete) return;
    const target = positionToDelete;
    try {
      await deletePositionMutation.mutateAsync(target.id);
      if (selectedPositionId === target.id) {
        resetPositionForm();
      }
      setPositionToDelete(null);
      notify({ title: "Должность удалена", description: target.name, tone: "success" });
    } catch (error) {
      setPositionToDelete(null);
      if (isApiError(error) && error.status === 409) {
        notify({
          title: "Нельзя удалить должность",
          description: error.message || "Должность используется — переведите её в архив",
          tone: "error",
        });
        return;
      }
      notify({
        title: "Не удалось удалить должность",
        description: isApiError(error) ? error.message : "Попробуйте повторить позже",
        tone: "error",
      });
    }
  };

  const deletePosition = async (position: PositionResponse) => {
    if (position.employees_count > 0) {
      if (!position.is_active) {
        notify({
          title: "Нельзя удалить должность",
          description: `Должность «${position.name}» указана у ${position.employees_count} сотрудников`,
          tone: "info",
        });
        return;
      }
      try {
        await updatePositionMutation.mutateAsync({
          positionId: position.id,
          payload: { is_active: false },
        });
        if (selectedPositionId === position.id) {
          setPositionForm((current) => ({ ...current, active: false }));
        }
        notify({
          title: "Должность перенесена в архив",
          description: `Должность указана у ${position.employees_count} сотрудников`,
          tone: "info",
        });
      } catch (error) {
        notify({
          title: "Не удалось перенести должность в архив",
          description: isApiError(error) ? error.message : "Попробуйте повторить позже",
          tone: "error",
        });
      }
      return;
    }

    setPositionToDelete(position);
  };

  const submitPosition = async () => {
    const name = positionForm.name.trim();
    const nextFieldErrors: PositionFormFieldErrors = {};

    if (!name) {
      nextFieldErrors.name = "Укажите название должности";
    } else if (name.length > 150) {
      nextFieldErrors.name = "Название не должно превышать 150 символов";
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setPositionFieldErrors(nextFieldErrors);
      setPositionError(undefined);
      return;
    }

    setPositionFieldErrors({});
    setPositionError(undefined);

    try {
      if (positionForm.id !== null) {
        await updatePositionMutation.mutateAsync({
          positionId: positionForm.id,
          payload: {
            name,
            is_active: positionForm.active,
          },
        });
        notify({ title: "Должность обновлена", description: name, tone: "success" });
      } else {
        await createPositionMutation.mutateAsync({
          name,
          is_active: positionForm.active,
        });
        notify({ title: "Должность добавлена", description: name, tone: "success" });
      }
      resetPositionForm();
    } catch (error) {
      applyFormApiError(error, {
        fallbackMessage: "Не удалось сохранить должность",
        onFieldErrors: (serverFields) => {
          const { mapped, hasAny } = pickFieldErrors(serverFields, ["name"] as const);
          setPositionFieldErrors(mapped);
          return hasAny;
        },
        onFormError: setPositionError,
      });
    }
  };

  const selectedDepartmentEmployees =
    departmentForm.id !== null
      ? (departments.find((item) => item.id === departmentForm.id)?.employees_count ?? 0)
      : 0;
  const selectedPositionEmployees =
    positionForm.id !== null
      ? (positions.find((item) => item.id === positionForm.id)?.employees_count ?? 0)
      : 0;

  const isSubmitting = createRoleMutation.isPending || updateRoleMutation.isPending;
  const isSubmittingDepartment =
    createDepartmentMutation.isPending || updateDepartmentMutation.isPending;
  const isSubmittingPosition =
    createPositionMutation.isPending || updatePositionMutation.isPending;
  const loadErrorMessage = isApiError(rolesQuery.error) ? rolesQuery.error.message : undefined;
  const departmentsLoadErrorMessage = isApiError(departmentsQuery.error)
    ? departmentsQuery.error.message
    : undefined;
  const positionsLoadErrorMessage = isApiError(positionsQuery.error)
    ? positionsQuery.error.message
    : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">Справочники</h1>
          <p className="mt-2 text-body text-muted">
            Роли в команде, подразделения и должности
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
            ? "mt-4 grid min-h-0 flex-1 gap-5 xl:grid-cols-[minmax(0,1010px)_minmax(340px,506px)]"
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
        ) : tab === "departments" ? (
          <>
            <DepartmentsListCard
              departments={filteredDepartments}
              allDepartments={departments}
              total={departments.length}
              query={query}
              onQueryChange={setQuery}
              selectedId={selectedDepartmentId}
              isLoading={departmentsQuery.isPending}
              isError={departmentsQuery.isError}
              errorMessage={departmentsLoadErrorMessage}
              onRetry={() => {
                void departmentsQuery.refetch();
              }}
              canManage={isAdmin}
              onEdit={editDepartment}
              onToggleArchive={(department) => {
                void toggleDepartmentArchive(department);
              }}
              onDelete={(department) => {
                void deleteDepartment(department);
              }}
            />

            {isAdmin ? (
              <DepartmentFormCard
                values={departmentForm}
                departments={departments}
                usedEmployees={selectedDepartmentEmployees}
                error={departmentError}
                fieldErrors={departmentFieldErrors}
                isSubmitting={isSubmittingDepartment}
                focusKey={focusKey}
                onChange={(patch) => {
                  setDepartmentForm((current) => ({ ...current, ...patch }));
                  if (patch.name !== undefined || patch.parentId !== undefined) {
                    setDepartmentError(undefined);
                    setDepartmentFieldErrors((current) => ({
                      ...current,
                      ...(patch.name !== undefined ? { name: undefined } : {}),
                      ...(patch.parentId !== undefined ? { parent_id: undefined } : {}),
                    }));
                  }
                }}
                onSubmit={() => {
                  void submitDepartment();
                }}
              />
            ) : null}
          </>
        ) : (
          <>
            <PositionsListCard
              positions={filteredPositions}
              allPositions={positions}
              total={positions.length}
              query={query}
              onQueryChange={setQuery}
              selectedId={selectedPositionId}
              isLoading={positionsQuery.isPending}
              isError={positionsQuery.isError}
              errorMessage={positionsLoadErrorMessage}
              onRetry={() => {
                void positionsQuery.refetch();
              }}
              canManage={isAdmin}
              onEdit={editPosition}
              onToggleArchive={(position) => {
                void togglePositionArchive(position);
              }}
              onDelete={(position) => {
                void deletePosition(position);
              }}
            />

            {isAdmin ? (
              <PositionFormCard
                values={positionForm}
                usedEmployees={selectedPositionEmployees}
                error={positionError}
                fieldErrors={positionFieldErrors}
                isSubmitting={isSubmittingPosition}
                focusKey={focusKey}
                onChange={(patch) => {
                  setPositionForm((current) => ({ ...current, ...patch }));
                  if (patch.name !== undefined) {
                    setPositionError(undefined);
                    setPositionFieldErrors((current) => ({
                      ...current,
                      name: undefined,
                    }));
                  }
                }}
                onSubmit={() => {
                  void submitPosition();
                }}
              />
            ) : null}
          </>
        )}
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

      <ConfirmModal
        open={departmentToDelete !== null}
        title="Удалить подразделение?"
        description={
          departmentToDelete
            ? `Подразделение «${departmentToDelete.name}» будет удалено из справочника.`
            : undefined
        }
        confirmLabel="Удалить"
        isLoading={deleteDepartmentMutation.isPending}
        onConfirm={handleConfirmDeleteDepartment}
        onCancel={() => setDepartmentToDelete(null)}
      />

      <ConfirmModal
        open={positionToDelete !== null}
        title="Удалить должность?"
        description={
          positionToDelete
            ? `Должность «${positionToDelete.name}» будет удалена из справочника.`
            : undefined
        }
        confirmLabel="Удалить"
        isLoading={deletePositionMutation.isPending}
        onConfirm={handleConfirmDeletePosition}
        onCancel={() => setPositionToDelete(null)}
      />
    </div>
  );
}
