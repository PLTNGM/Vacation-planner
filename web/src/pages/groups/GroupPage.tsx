import { useMemo, useState } from "react";

import { useLocation, useParams } from "react-router-dom";

import { useToast } from "@/app/providers/useToast";
import { AddMemberModal, GroupMembersCard, GroupRolesMatrix, GroupSummaryCard } from "@/features/groups";
import { mockCampaign, mockGroups } from "@/mocks/dashboard";
import { employeeEmail, mockEmployees } from "@/mocks/employees";
import {
  avatarClassFor,
  initialsOf,
  mockGroupMembersByGroup,
  mockGroupSummary,
  shortName,
  type GroupMember,
} from "@/mocks/groups";
import { pluralize } from "@/shared/lib/format";
import { Button } from "@/shared/ui";

type GroupLocationState = {
  name?: string;
  managerId?: string | null;
  managerName?: string | null;
  active?: boolean;
} | null;

/**
 * A5 · Карточка контрольной группы (`/admin/groups/:groupId`).
 * Макет FigCraft: слева сводка 440 × 300 и матрица «Роль → сотрудники»,
 * справа «Участники» с поиском, ролями и меню действий; добавление участника —
 * через модалку с проверкой дубля «сотрудник + роль».
 */
export function GroupPage() {
  const { groupId } = useParams();
  const location = useLocation();
  const { notify } = useToast();
  const locationState = (location.state as GroupLocationState) ?? null;

  const isPayment = groupId === mockGroupSummary.id;
  const baseGroup = mockGroups.find((group) => group.id === groupId);
  const baseManagerName = baseGroup?.manager ?? null;
  const managerFromState = locationState?.managerName
    ? {
        name: shortName(locationState.managerName),
        initials: initialsOf(locationState.managerName),
      }
    : null;
  const managerFromBase = baseManagerName
    ? {
        name: baseManagerName,
        initials: baseManagerName
          .split(/\s+/)
          .slice(0, 2)
          .map((part) => part.charAt(0).toUpperCase())
          .join(""),
      }
    : null;
  const initialManager = isPayment
    ? { name: mockGroupSummary.managerName, initials: mockGroupSummary.managerInitials }
    : (managerFromState ?? managerFromBase);

  const name = isPayment
    ? mockGroupSummary.name
    : (locationState?.name ?? baseGroup?.name ?? "Новая группа");
  const campaignYear = mockCampaign.year;

  const [members, setMembers] = useState<GroupMember[]>(
    () => mockGroupMembersByGroup[groupId ?? ""] ?? [],
  );
  const [manager, setManager] = useState(initialManager);
  const [status, setStatus] = useState<"active" | "archived">(
    isPayment ? "active" : locationState?.active === false ? "archived" : "active",
  );
  const [query, setQuery] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<GroupMember | null>(null);

  const normalizedQuery = query.trim().toLowerCase();
  const visibleMembers = useMemo(() => {
    if (!normalizedQuery) return members;
    return members.filter((member) => {
      const employee = member.employeeId
        ? mockEmployees.find((item) => item.id === member.employeeId)
        : undefined;
      return (
        member.fullName.toLowerCase().includes(normalizedQuery) ||
        member.email.toLowerCase().includes(normalizedQuery) ||
        (employee?.personnelNumber ?? "").includes(normalizedQuery)
      );
    });
  }, [members, normalizedQuery]);

  const rolesCount = new Set(members.map((member) => member.roleId)).size;
  const inCampaign = status === "active" && (isPayment || Boolean(baseGroup?.inCampaign));

  const openAdd = () => {
    setEditingMember(null);
    setModalOpen(true);
  };

  const openChangeRole = (member: GroupMember) => {
    setEditingMember(member);
    setModalOpen(true);
  };

  const addMember = (employeeId: string, roleId: string) => {
    const employee = mockEmployees.find((item) => item.id === employeeId);
    if (!employee) return;
    const member: GroupMember = {
      id: `m-${Date.now()}`,
      employeeId: employee.id,
      fullName: shortName(employee.fullName),
      email: employeeEmail(employee.id),
      initials: initialsOf(employee.fullName),
      avatarClass: avatarClassFor(members.length),
      roleId,
    };
    setMembers((current) => [...current, member]);
    notify({ title: "Участник добавлен", description: member.fullName, tone: "success" });
  };

  const changeRole = (memberId: string, roleId: string) => {
    setMembers((current) =>
      current.map((member) => (member.id === memberId ? { ...member, roleId } : member)),
    );
    notify({ title: "Роль участника обновлена", tone: "success" });
  };

  const makeManager = (member: GroupMember) => {
    setManager({ name: member.fullName, initials: member.initials });
    notify({
      title: "Назначен руководитель группы",
      description: member.fullName,
      tone: "success",
    });
  };

  const removeMember = (member: GroupMember) => {
    setMembers((current) => current.filter((item) => item.id !== member.id));
    notify({ title: "Участник убран из группы", description: member.fullName, tone: "info" });
  };

  const toggleArchive = () => {
    const next = status === "active" ? "archived" : "active";
    setStatus(next);
    notify({
      title: next === "archived" ? "Группа перенесена в архив" : "Группа восстановлена",
      description: name,
      tone: "success",
    });
  };

  const membersWord = pluralize(members.length, ["участник", "участника", "участников"]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="truncate text-h1 font-bold text-ink">Группа «{name}»</h1>
          <p className="mt-2 text-body text-muted">
            Контрольные группы · {members.length} {membersWord} · руководитель{" "}
            {manager?.name ?? "не назначен"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={toggleArchive}>
            {status === "archived" ? "Вернуть из архива" : "Архивировать"}
          </Button>
          <Button onClick={openAdd}>Добавить участника</Button>
        </div>
      </header>

      <div className="mt-4 grid min-h-0 flex-1 gap-4 xl:grid-cols-[440px_minmax(0,1fr)]">
        <div className="flex min-h-0 flex-col gap-4">
          <GroupSummaryCard
            name={name}
            status={status}
            managerName={manager?.name ?? null}
            managerInitials={manager?.initials ?? null}
            membersCount={members.length}
            rolesCount={rolesCount}
            campaignYear={campaignYear}
            inCampaign={inCampaign}
          />

          <GroupRolesMatrix members={members} />
        </div>

        <GroupMembersCard
          members={visibleMembers}
          totalMembers={members.length}
          query={query}
          onQueryChange={setQuery}
          onChangeRole={openChangeRole}
          onMakeManager={makeManager}
          onRemove={removeMember}
          onAddFirst={openAdd}
        />
      </div>

      {modalOpen ? (
        <AddMemberModal
          key={editingMember?.id ?? "new"}
          editing={editingMember}
          members={members}
          onClose={() => setModalOpen(false)}
          onAdd={addMember}
          onChangeRole={changeRole}
        />
      ) : null}
    </div>
  );
}
