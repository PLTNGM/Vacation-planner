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
  DictionariesTabs,
  RoleFormCard,
  RolesListCard,
  type DictionaryTab,
  type RoleFormFieldErrors,
  type RoleFormValues,
} from "@/features/dictionaries";
import { applyFormApiError, isApiError, pickFieldErrors } from "@/shared/api/errors";
import type { RoleResponse } from "@/shared/api/types";
import { Button, ConfirmModal } from "@/shared/ui";

const NEW_ROLE: RoleFormValues = {
  id: null,
  name: "",
  description: "",
  color: DEFAULT_ROLE_COLOR,
};

/**
 * A4 · Справочник функциональных ролей (`/admin/dictionaries`).
 * Макет FigCraft: слева карточка списка 1010 px, справа панель редактирования 506 px,
 * сверху сегментированный переключатель «Роли в команде».
 */
export function DictionariesPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const isAdmin = user?.systemRole === "admin";

  const [tab, setTab] = useState<DictionaryTab>("roles");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [focusKey, setFocusKey] = useState(0);

  const [roleForm, setRoleForm] = useState<RoleFormValues>(NEW_ROLE);
  const [roleError, setRoleError] = useState<string>();
  const [roleFieldErrors, setRoleFieldErrors] = useState<RoleFormFieldErrors>({});
  const [roleToDelete, setRoleToDelete] = useState<RoleResponse | null>(null);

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

  const resetForm = () => {
    setSelectedId(null);
    setRoleForm(NEW_ROLE);
    setRoleError(undefined);
    setRoleFieldErrors({});
  };

  const startNew = () => {
    resetForm();
    setFocusKey((current) => current + 1);
  };

  const editRole = (role: RoleResponse) => {
    setSelectedId(role.id);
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
      if (selectedId === target.id) {
        resetForm();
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
      resetForm();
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

  const isSubmitting = createRoleMutation.isPending || updateRoleMutation.isPending;
  const loadErrorMessage = isApiError(rolesQuery.error) ? rolesQuery.error.message : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">Справочники</h1>
          <p className="mt-2 text-body text-muted">Роли в команде</p>
        </div>

        {isAdmin ? <Button onClick={startNew}>Добавить роль</Button> : null}
      </header>

      <div className="mt-4 shrink-0">
        <DictionariesTabs value={tab} onChange={setTab} />
      </div>

      <div
        className={
          isAdmin
            ? "mt-4 grid min-h-0 flex-1 gap-5 xl:grid-cols-[minmax(0,1010px)_506px]"
            : "mt-4 grid min-h-0 flex-1 grid-cols-1 gap-5"
        }
      >
        <RolesListCard
          roles={filteredRoles}
          total={roles.length}
          query={query}
          onQueryChange={setQuery}
          selectedId={selectedId}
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
              if (patch.name !== undefined || patch.description !== undefined || patch.color !== undefined) {
                setRoleError(undefined);
                setRoleFieldErrors((current) => ({
                  ...current,
                  ...(patch.name !== undefined ? { name: undefined } : {}),
                  ...(patch.description !== undefined ? { description: undefined } : {}),
                  ...(patch.color !== undefined ? { color: undefined } : {}),
                }));
              }
            }}
            onCancelEdit={resetForm}
            onSubmit={() => {
              void submitRole();
            }}
          />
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
