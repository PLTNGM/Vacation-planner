import { useCallback, useMemo, useState } from "react";

import { Layers } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { useAuth } from "@/app/providers/useAuth";
import { useToast } from "@/app/providers/useToast";
import {
  useAllControlGroupsQuery,
  useArchiveControlGroupMutation,
  useCreateControlGroupMutation,
  useUpdateControlGroupMutation,
} from "@/entities/control-group";
import { applyFormApiError, isApiError } from "@/shared/api/errors";
import type { ControlGroupListItemResponse, EntityStatusFilter } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import { pluralize } from "@/shared/lib/format";
import { isOneOf, isString, useSessionState } from "@/shared/lib/useSessionState";
import { useDebouncedValue } from "@/shared/lib/useDebouncedValue";
import {
  Button,
  Card,
  ConfirmModal,
  EmptyState,
  Input,
  Modal,
  RadioGroup,
  RowActionsMenu,
  SearchInput,
  Select,
  Skeleton,
  StatTile,
  StatusChip,
} from "@/shared/ui";

const ADMIN_GRID =
  "col-span-full grid grid-cols-[minmax(0,1fr)_140px_140px_44px] items-center gap-x-4";
const READONLY_GRID =
  "col-span-full grid grid-cols-[minmax(0,1fr)_140px_140px] items-center gap-x-4";

/**
 * A5 · Список контрольных групп (`/admin/groups`).
 * Отображает реальные группы из `/api/v1/control-groups`, фильтры по статусу и названию,
 * сводные плитки и (для admin) создание и архивацию/восстановление групп.
 */
export function GroupsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { notify } = useToast();
  const isAdmin = user?.systemRole === "admin";

  const [query, setQuery] = useSessionState("vp:groups:query", "", isString);
  const [statusFilter, setStatusFilter] = useSessionState<EntityStatusFilter>(
    "vp:groups:status",
    "all",
    isOneOf("all", "active", "archived"),
  );

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [createStatus, setCreateStatus] = useState<"active" | "archived">("active");
  const [nameError, setNameError] = useState<string>();
  const [descriptionError, setDescriptionError] = useState<string>();
  const [formError, setFormError] = useState<string>();
  const [groupToArchive, setGroupToArchive] = useState<ControlGroupListItemResponse | null>(null);

  const debouncedQuery = useDebouncedValue(query, 300);
  const normalizedQuery = debouncedQuery.trim();

  const groupsQuery = useAllControlGroupsQuery({
    status: statusFilter,
    q: normalizedQuery || undefined,
  });

  const createGroupMutation = useCreateControlGroupMutation();
  const archiveGroupMutation = useArchiveControlGroupMutation();
  const updateGroupMutation = useUpdateControlGroupMutation();

  const groups = useMemo(() => groupsQuery.data?.items ?? [], [groupsQuery.data?.items]);
  const totalGroups = groupsQuery.data?.total ?? groups.length;
  const activeCount = useMemo(
    () => groups.filter((group) => group.is_active).length,
    [groups],
  );
  const archivedCount = useMemo(
    () => groups.filter((group) => !group.is_active).length,
    [groups],
  );
  const totalMembers = useMemo(
    () => groups.reduce((sum, group) => sum + group.active_members_count, 0),
    [groups],
  );
  const averageMembers = groups.length > 0 ? Math.round(totalMembers / groups.length) : 0;

  const gridClass = isAdmin ? ADMIN_GRID : READONLY_GRID;

  const closeCreate = useCallback(() => {
    setCreateOpen(false);
  }, []);

  const openCreate = () => {
    setName("");
    setDescription("");
    setCreateStatus("active");
    setNameError(undefined);
    setDescriptionError(undefined);
    setFormError(undefined);
    setCreateOpen(true);
  };

  const submitCreate = async () => {
    const trimmedName = name.trim();
    const trimmedDescription = description.trim();

    if (!trimmedName) {
      setNameError("Укажите название контрольной группы");
      return;
    }
    if (trimmedName.length > 150) {
      setNameError("Название не должно превышать 150 символов");
      return;
    }
    if (trimmedDescription.length > 255) {
      setDescriptionError("Описание не должно превышать 255 символов");
      return;
    }

    setNameError(undefined);
    setDescriptionError(undefined);
    setFormError(undefined);

    try {
      const created = await createGroupMutation.mutateAsync({
        name: trimmedName,
        description: trimmedDescription || null,
      });

      if (createStatus === "archived") {
        await archiveGroupMutation.mutateAsync(created.id);
      }

      setCreateOpen(false);
      notify({
        title: createStatus === "archived" ? "Группа создана в архиве" : "Группа создана",
        description: trimmedName,
        tone: "success",
      });
      navigate(`/admin/groups/${created.id}`);
    } catch (error) {
      applyFormApiError(error, {
        fallbackMessage: "Не удалось создать контрольную группу",
        onFieldErrors: (serverFields) => {
          setNameError(serverFields.name);
          setDescriptionError(serverFields.description);
          return Boolean(serverFields.name || serverFields.description);
        },
        onFormError: setFormError,
      });
    }
  };

  const handleConfirmArchive = async () => {
    if (!groupToArchive) return;
    const target = groupToArchive;
    try {
      await archiveGroupMutation.mutateAsync(target.id);
      setGroupToArchive(null);
      notify({
        title: "Группа перенесена в архив",
        description: target.name,
        tone: "success",
      });
    } catch (error) {
      notify({
        title: "Не удалось изменить статус группы",
        description: isApiError(error) ? error.message : "Попробуйте повторить позже",
        tone: "error",
      });
    }
  };

  const handleRestore = async (group: ControlGroupListItemResponse) => {
    try {
      await updateGroupMutation.mutateAsync({
        groupId: group.id,
        payload: { is_active: true },
      });
      notify({
        title: "Группа восстановлена",
        description: group.name,
        tone: "success",
      });
    } catch (error) {
      notify({
        title: "Не удалось изменить статус группы",
        description: isApiError(error) ? error.message : "Попробуйте повторить позже",
        tone: "error",
      });
    }
  };

  const isCreating = createGroupMutation.isPending || archiveGroupMutation.isPending;
  const loadErrorMessage = isApiError(groupsQuery.error) ? groupsQuery.error.message : undefined;
  const groupsWord = pluralize(totalGroups, ["группа", "группы", "групп"]);
  const membersWord = pluralize(totalMembers, ["участник", "участника", "участников"]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">Контрольные группы</h1>
          <p className="mt-2 text-body text-muted">
            {totalGroups} {groupsWord} · {totalMembers} {membersWord}
          </p>
        </div>

        {isAdmin ? <Button onClick={openCreate}>Создать группу</Button> : null}
      </header>

      <div className="grid shrink-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Всего групп" value={totalGroups} hint="по выбранным фильтрам" />
        <StatTile label="Активные" value={activeCount} hint="участвуют в планировании" />
        <StatTile
          label="Участников"
          value={totalMembers}
          hint={`в среднем ${averageMembers} на группу`}
        />
        <StatTile label="Архив" value={archivedCount} hint="скрыты из активного списка" />
      </div>

      <Card
        className="min-h-0 flex-1"
        title="Все группы"
        count={groups.length}
        subtitle="Состав участников и статус контрольных групп"
        actions={
          <>
            <Select
              aria-label="Статус групп"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as EntityStatusFilter)}
              className="h-9 w-[170px] bg-surface-soft text-[12px]"
            >
              <option value="all">Все статусы</option>
              <option value="active">Активные</option>
              <option value="archived">Архивные</option>
            </Select>

            <SearchInput
              className="w-[300px]"
              placeholder="Поиск группы"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </>
        }
        bodyClassName="pt-[18px]"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Показано {groups.length} из {totalGroups} групп
            </span>
            <span className="text-faint">Сотрудник может входить в несколько групп</span>
          </div>
        }
      >
        <div className="scrollbar-subtle overflow-x-auto">
          <div className="grid">
            <div
              className={`${gridClass} border-b border-line-soft pb-2 text-table-head font-bold whitespace-nowrap text-faint uppercase`}
            >
              <span>Группа</span>
              <span>Участников</span>
              <span>Статус</span>
              {isAdmin ? (
                <span className="text-right">
                  <span className="sr-only">Действия</span>
                </span>
              ) : null}
            </div>

            {groupsQuery.isPending ? (
              <div aria-label="Загрузка списка групп" className="contents">
                {Array.from({ length: 5 }).map((_, index) => (
                  <div
                    key={index}
                    className={cn(
                      gridClass,
                      "h-[58px] border-b border-line-soft last:border-b-0",
                    )}
                  >
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="h-4 w-12" />
                    <Skeleton className="h-6 w-20" />
                    {isAdmin ? <Skeleton className="ml-auto h-7 w-7" /> : null}
                  </div>
                ))}
              </div>
            ) : groupsQuery.isError ? (
              <EmptyState
                className="col-span-full"
                title="Не удалось загрузить группы"
                description={loadErrorMessage ?? "Проверьте соединение и попробуйте снова"}
                action={
                  <Button
                    variant="secondary"
                    onClick={() => {
                      void groupsQuery.refetch();
                    }}
                  >
                    Повторить
                  </Button>
                }
              />
            ) : (
              <>
                <ul className="contents [&>li+li]:border-t [&>li+li]:border-line-soft">
                  {groups.map((group) => (
                    <li
                      key={group.id}
                      className={`${gridClass} min-h-[56px] cursor-pointer py-2 transition-colors hover:bg-surface-soft`}
                      onClick={() => navigate(`/admin/groups/${group.id}`)}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[12.5px] leading-[15px] font-semibold text-ink">
                          {group.name}
                        </span>
                        {group.description ? (
                          <span className="mt-0.5 block truncate text-[11px] leading-[14px] text-muted">
                            {group.description}
                          </span>
                        ) : null}
                      </span>

                      <span className="text-[12px] leading-[15px] text-ink-soft">
                        {group.active_members_count}
                      </span>

                      <span>
                        <StatusChip tone={group.is_active ? "dark" : "muted"}>
                          {group.is_active ? "Активна" : "Архив"}
                        </StatusChip>
                      </span>

                      {isAdmin ? (
                        <span className="flex justify-end">
                          <RowActionsMenu
                            ariaLabel={`Действия: ${group.name}`}
                            items={[
                              {
                                label: "Открыть карточку",
                                onClick: () => navigate(`/admin/groups/${group.id}`),
                              },
                              {
                                label: "Участники и роли",
                                onClick: () => navigate(`/admin/groups/${group.id}`),
                              },
                              {
                                label: group.is_active
                                  ? "Архивировать"
                                  : "Восстановить из архива",
                                tone: group.is_active ? "danger" : "default",
                                onClick: () => {
                                  if (group.is_active) {
                                    setGroupToArchive(group);
                                  } else {
                                    void handleRestore(group);
                                  }
                                },
                              },
                            ]}
                          />
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>

                {groups.length === 0 ? (
                  <EmptyState
                    className="col-span-full"
                    icon={<Layers size={32} strokeWidth={1.5} />}
                    title="Группы не найдены"
                    description={
                      normalizedQuery || statusFilter !== "all"
                        ? "Измените поисковый запрос или фильтр статуса."
                        : isAdmin
                          ? "Создайте первую контрольную группу."
                          : "Контрольные группы не назначены. Обратитесь к администратору."
                    }
                    action={
                      isAdmin ? <Button onClick={openCreate}>Создать группу</Button> : undefined
                    }
                  />
                ) : null}
              </>
            )}
          </div>
        </div>
      </Card>

      <Modal
        open={createOpen}
        title="Новая контрольная группа"
        description="Название, описание и начальный статус группы"
        onClose={closeCreate}
        footer={
          <>
            <Button variant="secondary" onClick={closeCreate} disabled={isCreating}>
              Отмена
            </Button>
            <Button
              onClick={() => {
                void submitCreate();
              }}
              disabled={isCreating}
            >
              {isCreating ? "Сохранение..." : "Сохранить"}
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

          <Input
            label="Название"
            required
            value={name}
            placeholder="Например, «Платёжный контур»"
            error={nameError}
            onChange={(event) => {
              setName(event.target.value);
              setNameError(undefined);
              setFormError(undefined);
            }}
          />

          <Input
            label="Описание"
            value={description}
            placeholder="Краткое описание контура или отдела"
            error={descriptionError}
            onChange={(event) => {
              setDescription(event.target.value);
              setDescriptionError(undefined);
              setFormError(undefined);
            }}
          />

          <RadioGroup
            label="Статус"
            name="group-status"
            value={createStatus}
            options={[
              {
                value: "active",
                label: "Активна",
                description: "Доступна для графиков отпусков и планирования",
              },
              {
                value: "archived",
                label: "Архив",
                description: "Остаётся в истории, но скрыта из активного планирования",
              },
            ]}
            onValueChange={(next) => setCreateStatus(next as "active" | "archived")}
          />
        </div>
      </Modal>

      <ConfirmModal
        open={groupToArchive !== null}
        title="Архивировать группу?"
        description={
          groupToArchive
            ? `Контрольная группа «${groupToArchive.name}» будет перенесена в архив и скрыта из активного планирования.`
            : undefined
        }
        confirmLabel="Архивировать"
        isLoading={archiveGroupMutation.isPending}
        onConfirm={handleConfirmArchive}
        onCancel={() => setGroupToArchive(null)}
      />
    </div>
  );
}
