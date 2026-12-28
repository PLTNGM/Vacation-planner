import { useCallback, useContext, useMemo, useState } from "react";

import { useNavigate, useParams } from "react-router-dom";

import { useAuth } from "@/app/providers/useAuth";
import { useToast } from "@/app/providers/useToast";
import { YearContext } from "@/app/providers/year-context";
import {
  useArchiveControlGroupMutation,
  useControlGroupQuery,
  useRemoveGroupMemberMutation,
  useUpdateControlGroupMutation,
} from "@/entities/control-group";
import { useRolesQuery } from "@/entities/role";
import {
  AddMemberModal,
  EditGroupModal,
  GroupMembersCard,
  GroupRolesMatrix,
  GroupSummaryCard,
} from "@/features/groups";
import { isApiError } from "@/shared/api/errors";
import type { ControlGroupMemberResponse } from "@/shared/api/types";
import { pluralize } from "@/shared/lib/format";
import { isString, useSessionState } from "@/shared/lib/useSessionState";
import { Button, ConfirmModal, EmptyState, Skeleton } from "@/shared/ui";

/**
 * A5 · Карточка контрольной группы (`/admin/groups/:groupId`).
 * Загружает состав группы, ролевую матрицу и справочник ролей с API,
 * поддерживает редактирование/архивацию группы и мультивыбор ролей участников для admin.
 */
export function GroupPage() {
  const { groupId } = useParams();
  const navigate = useNavigate();

  const parsedGroupId = groupId ? Number(groupId) : NaN;
  const validGroupId =
    Number.isInteger(parsedGroupId) && parsedGroupId >= 1 ? parsedGroupId : undefined;

  if (validGroupId === undefined) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <EmptyState
          title="Контрольная группа не найдена"
          description="Некорректный идентификатор группы."
          action={
            <Button variant="secondary" onClick={() => navigate("/admin/groups")}>
              К списку групп
            </Button>
          }
        />
      </div>
    );
  }

  return <GroupDetailView key={validGroupId} groupId={validGroupId} />;
}

function GroupDetailView({ groupId }: { groupId: number }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { notify } = useToast();
  const yearContext = useContext(YearContext);
  const campaignYear = yearContext?.selectedYear ?? new Date().getFullYear();
  const isAdmin = user?.systemRole === "admin";
  const canViewHistory = user?.systemRole === "admin" || user?.systemRole === "manager";

  const groupQuery = useControlGroupQuery(groupId);
  const rolesQuery = useRolesQuery();

  const archiveMutation = useArchiveControlGroupMutation();
  const updateMutation = useUpdateControlGroupMutation();
  const removeMemberMutation = useRemoveGroupMemberMutation();

  const [query, setQuery] = useSessionState(`vp:group:${groupId}:query`, "", isString);
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<ControlGroupMemberResponse | null>(null);
  const [editGroupOpen, setEditGroupOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [memberToRemove, setMemberToRemove] = useState<ControlGroupMemberResponse | null>(null);

  const closeMemberModal = useCallback(() => {
    setMemberModalOpen(false);
  }, []);

  const closeEditGroupModal = useCallback(() => {
    setEditGroupOpen(false);
  }, []);

  const group = groupQuery.data;
  const members = useMemo(() => group?.members ?? [], [group?.members]);
  const roleSummary = useMemo(() => group?.role_summary ?? [], [group?.role_summary]);
  const roles = useMemo(() => rolesQuery.data ?? [], [rolesQuery.data]);

  const normalizedQuery = query.trim().toLowerCase();
  const visibleMembers = useMemo(() => {
    if (!normalizedQuery) return members;
    return members.filter(
      (member) =>
        member.full_name.toLowerCase().includes(normalizedQuery) ||
        (member.email ?? "").toLowerCase().includes(normalizedQuery),
    );
  }, [members, normalizedQuery]);

  const existingMemberIds = useMemo(
    () => members.map((member) => member.employee_id),
    [members],
  );

  if (groupQuery.isPending) {
    return (
      <div aria-label="Загрузка карточки группы" className="flex min-h-0 flex-1 flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-2">
            <Skeleton className="h-8 w-72" />
            <Skeleton className="h-4 w-52" />
          </div>
          <Skeleton className="h-11 w-48" />
        </div>
        <div className="grid min-h-0 flex-1 gap-4 xl:grid-cols-[440px_minmax(0,1fr)]">
          <div className="flex flex-col gap-4">
            <Skeleton className="h-[260px] w-full rounded-card" />
            <Skeleton className="h-[320px] w-full rounded-card" />
          </div>
          <Skeleton className="h-full min-h-[400px] w-full rounded-card" />
        </div>
      </div>
    );
  }

  if (groupQuery.isError || !group) {
    const isNotFound = isApiError(groupQuery.error) && groupQuery.error.status === 404;
    const errorMessage = isApiError(groupQuery.error)
      ? groupQuery.error.message
      : "Проверьте соединение и попробуйте снова";

    return (
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <EmptyState
          title={isNotFound ? "Контрольная группа не найдена" : "Не удалось загрузить группу"}
          description={isNotFound ? "Возможно, группа была удалена или не существует." : errorMessage}
          action={
            isNotFound ? (
              <Button variant="secondary" onClick={() => navigate("/admin/groups")}>
                К списку групп
              </Button>
            ) : (
              <Button
                variant="secondary"
                onClick={() => {
                  void groupQuery.refetch();
                }}
              >
                Повторить
              </Button>
            )
          }
        />
      </div>
    );
  }

  const openAdd = () => {
    setEditingMember(null);
    setMemberModalOpen(true);
  };

  const openEditRoles = (member: ControlGroupMemberResponse) => {
    setEditingMember(member);
    setMemberModalOpen(true);
  };

  const handleConfirmRemoveMember = async () => {
    if (!memberToRemove) return;
    const target = memberToRemove;
    try {
      await removeMemberMutation.mutateAsync({
        groupId: group.id,
        employeeId: target.employee_id,
      });
      setMemberToRemove(null);
      notify({
        title: "Участник убран из группы",
        description: target.full_name,
        tone: "info",
      });
    } catch (error) {
      notify({
        title: "Не удалось убрать участника",
        description: isApiError(error) ? error.message : "Попробуйте повторить позже",
        tone: "error",
      });
    }
  };

  const handleConfirmArchive = async () => {
    try {
      await archiveMutation.mutateAsync(group.id);
      setArchiveConfirmOpen(false);
      notify({
        title: "Группа перенесена в архив",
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

  const handleRestore = async () => {
    try {
      await updateMutation.mutateAsync({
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

  const isStatusPending = archiveMutation.isPending || updateMutation.isPending;
  const membersWord = pluralize(members.length, ["участник", "участника", "участников"]);
  const rolesWord = pluralize(roleSummary.length, ["роль", "роли", "ролей"]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="truncate text-h1 font-bold text-ink">Группа «{group.name}»</h1>
          <p className="mt-2 text-body text-muted">
            Контрольные группы · {members.length} {membersWord} · {roleSummary.length} {rolesWord}
          </p>
        </div>

        {isAdmin || canViewHistory ? (
          <div className="flex flex-wrap items-center gap-2">
            {canViewHistory ? (
              <Button
                variant="secondary"
                onClick={() => navigate(`/admin/history?group_id=${group.id}`)}
              >
                История
              </Button>
            ) : null}
            {isAdmin ? (
              <>
                <Button variant="secondary" onClick={() => setEditGroupOpen(true)}>
                  Редактировать
                </Button>
                <Button
                  variant="secondary"
                  disabled={isStatusPending}
                  onClick={() => {
                    if (group.is_active) {
                      setArchiveConfirmOpen(true);
                    } else {
                      void handleRestore();
                    }
                  }}
                >
                  {group.is_active ? "Архивировать" : "Вернуть из архива"}
                </Button>
                <Button
                  onClick={openAdd}
                  disabled={!group.is_active}
                  title={
                    group.is_active
                      ? undefined
                      : "Восстановите группу, чтобы добавлять участников"
                  }
                >
                  Добавить участника
                </Button>
              </>
            ) : null}
          </div>
        ) : null}
      </header>

      <div className="mt-4 grid min-h-0 flex-1 gap-4 xl:grid-cols-[440px_minmax(0,1fr)]">
        <div className="flex min-h-0 flex-col gap-4">
          <GroupSummaryCard
            name={group.name}
            description={group.description}
            isActive={group.is_active}
            membersCount={members.length}
            rolesCount={roleSummary.length}
            campaignYear={campaignYear}
          />

          <GroupRolesMatrix roleSummary={roleSummary} members={members} />
        </div>

        <GroupMembersCard
          members={visibleMembers}
          totalMembers={members.length}
          query={query}
          onQueryChange={setQuery}
          canManage={isAdmin}
          isGroupActive={group.is_active}
          onEditRoles={openEditRoles}
          onRemove={(member) => setMemberToRemove(member)}
          onAddFirst={openAdd}
        />
      </div>

      {isAdmin && editGroupOpen ? (
        <EditGroupModal
          key={`edit-group-${group.id}-${group.updated_at}`}
          groupId={group.id}
          initialName={group.name}
          initialDescription={group.description}
          onClose={closeEditGroupModal}
        />
      ) : null}

      {isAdmin && memberModalOpen ? (
        <AddMemberModal
          key={editingMember ? `member-${editingMember.employee_id}` : "new-member"}
          groupId={group.id}
          editing={editingMember}
          existingMemberIds={existingMemberIds}
          roles={roles}
          onClose={closeMemberModal}
        />
      ) : null}

      <ConfirmModal
        open={archiveConfirmOpen}
        title="Архивировать группу?"
        description={`Контрольная группа «${group.name}» будет перенесена в архив и скрыта из активного планирования.`}
        confirmLabel="Архивировать"
        isLoading={archiveMutation.isPending}
        onConfirm={handleConfirmArchive}
        onCancel={() => setArchiveConfirmOpen(false)}
      />

      <ConfirmModal
        open={memberToRemove !== null}
        title="Убрать участника из группы?"
        description={
          memberToRemove
            ? `Сотрудник ${memberToRemove.full_name} будет исключён из контрольной группы «${group.name}».`
            : undefined
        }
        confirmLabel="Убрать"
        isLoading={removeMemberMutation.isPending}
        onConfirm={handleConfirmRemoveMember}
        onCancel={() => setMemberToRemove(null)}
      />
    </div>
  );
}
