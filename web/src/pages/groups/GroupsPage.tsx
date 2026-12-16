import { useMemo, useState } from "react";

import { Layers } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { useToast } from "@/app/providers/useToast";
import { mockCampaign, mockGroups } from "@/mocks/dashboard";
import { mockManagers } from "@/mocks/dictionaries";
import {
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  RadioGroup,
  RowActionsMenu,
  SearchInput,
  StatTile,
  StatusChip,
} from "@/shared/ui";

const GRID = "col-span-full grid grid-cols-subgrid items-center gap-x-4";

/**
 * A5 · Список контрольных групп (`/admin/groups`, шаг 1).
 * Макет FigCraft: 4 плитки сводки и таблица групп с поиском; «Создать группу»
 * открывает короткую форму (название, руководитель, статус) и ведёт в карточку.
 */
export function GroupsPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [query, setQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [managerId, setManagerId] = useState("");
  const [status, setStatus] = useState<"active" | "archived">("active");
  const [error, setError] = useState<string>();

  const groups = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return mockGroups;
    return mockGroups.filter(
      (group) =>
        group.name.toLowerCase().includes(normalized) ||
        (group.manager ?? "").toLowerCase().includes(normalized),
    );
  }, [query]);

  const totalGroups = mockGroups.length;
  const activeInCampaign = mockGroups.filter(
    (group) => group.status === "active" && group.inCampaign,
  ).length;
  const totalMembers = mockGroups.reduce((sum, group) => sum + group.members, 0);
  const averageMembers = Math.round(totalMembers / totalGroups);
  const withoutManager = mockGroups.filter(
    (group) => group.status === "active" && !group.manager,
  ).length;
  const archived = mockGroups.filter((group) => group.status === "archived").length;

  const openCreate = () => {
    setName("");
    setManagerId("");
    setStatus("active");
    setError(undefined);
    setCreateOpen(true);
  };

  const submitCreate = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Укажите название контрольной группы");
      return;
    }
    const manager = mockManagers.find((item) => item.id === managerId);
    setCreateOpen(false);
    notify({ title: "Группа создана", description: trimmed, tone: "success" });
    navigate(`/admin/groups/new-${Date.now()}`, {
      state: {
        name: trimmed,
        managerId: manager?.id ?? null,
        managerName: manager?.name ?? null,
        active: status === "active",
      },
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">Контрольные группы</h1>
          <p className="mt-2 text-body text-muted">
            {totalGroups} групп · {totalMembers} сотрудников · кампания {mockCampaign.year}
          </p>
        </div>

        <Button onClick={openCreate}>Создать группу</Button>
      </header>

      <div className="grid shrink-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Всего групп"
          value={totalGroups}
          hint={`в кампании ${mockCampaign.year} — ${activeInCampaign}`}
        />
        <StatTile
          label="Участников"
          value={totalMembers}
          hint={`в среднем ${averageMembers} на группу`}
        />
        <StatTile
          label="Без руководителя"
          value={withoutManager}
          hint="нужно назначить"
        />
        <StatTile label="Архив" value={archived} hint="в кампании не участвуют" />
      </div>

      <Card
        className="min-h-0 flex-1"
        title="Все группы"
        count={groups.length}
        subtitle={`Участники, роли и участие в кампании ${mockCampaign.year}`}
        actions={
          <SearchInput
            className="w-[300px]"
            placeholder="Поиск группы"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        }
        bodyClassName="pt-[18px]"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Показано {groups.length} из {mockGroups.length} групп
            </span>
            <span className="text-faint">
              Сотрудник может входить в несколько групп
            </span>
          </div>
        }
      >
        <div className="scrollbar-subtle overflow-x-auto">
          <div className="grid grid-cols-[max-content_max-content_max-content_max-content_max-content_max-content_auto] justify-between">
            <div
              className={`${GRID} border-b border-line-soft pb-2 text-table-head font-bold whitespace-nowrap text-faint uppercase`}
            >
              <span>Группа</span>
              <span>Участников</span>
              <span>Ролей</span>
              <span>Руководитель</span>
              <span>В кампании</span>
              <span>Статус</span>
              <span className="text-right">
                <span className="sr-only">Действия</span>
              </span>
            </div>

            <ul className="contents [&>li+li]:border-t [&>li+li]:border-line-soft">
              {groups.map((group) => (
                <li
                  key={group.id}
                  className={`${GRID} h-[50px] cursor-pointer transition-colors hover:bg-surface-soft`}
                  onClick={() => navigate(`/admin/groups/${group.id}`)}
                >
                  <span className="whitespace-nowrap text-[12.5px] leading-[15px] font-semibold text-ink">
                    {group.name}
                  </span>
                  <span className="text-[12px] leading-[15px] text-ink-soft">
                    {group.members}
                  </span>
                  <span className="text-[12px] leading-[15px] text-ink-soft">{group.roles}</span>
                  <span className="whitespace-nowrap text-[12px] leading-[15px] text-ink-soft">
                    {group.manager ?? "—"}
                  </span>
                  <span className="whitespace-nowrap text-[12px] leading-[15px] text-ink-soft">
                    {group.inCampaign ? "Участвует" : "Не участвует"}
                  </span>
                  <span>
                    <StatusChip tone={group.status === "active" ? "dark" : "muted"}>
                      {group.status === "active" ? "Активна" : "Архив"}
                    </StatusChip>
                  </span>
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
                      ]}
                    />
                  </span>
                </li>
              ))}
            </ul>

            {groups.length === 0 ? (
              <EmptyState
                className="col-span-full"
                icon={<Layers size={32} strokeWidth={1.5} />}
                title="Группы не найдены"
                description="Измените поисковый запрос или создайте новую контрольную группу."
                action={<Button onClick={openCreate}>Создать группу</Button>}
              />
            ) : null}
          </div>
        </div>
      </Card>

      <Modal
        open={createOpen}
        title="Новая контрольная группа"
        description="Название, ответственный руководитель и статус"
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Отмена
            </Button>
            <Button onClick={submitCreate}>Сохранить</Button>
          </>
        }
      >
        <div className="flex flex-col gap-4 pb-2">
          <Input
            label="Название"
            required
            value={name}
            placeholder="Например, «Платёжный контур»"
            error={error}
            onChange={(event) => {
              setName(event.target.value);
              setError(undefined);
            }}
          />

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="group-manager"
              className="text-caption font-medium text-ink-soft"
            >
              Ответственный руководитель
            </label>
            <select
              id="group-manager"
              value={managerId}
              onChange={(event) => setManagerId(event.target.value)}
              className="h-11 w-full rounded-control border border-line bg-surface px-3.5 text-body text-ink focus:border-accent focus:outline-none"
            >
              <option value="">Не назначен</option>
              {mockManagers.map((manager) => (
                <option key={manager.id} value={manager.id}>
                  {manager.name}
                </option>
              ))}
            </select>
          </div>

          <RadioGroup
            label="Статус"
            name="group-status"
            value={status}
            options={[
              { value: "active", label: "Активна", description: "Участвует в новых кампаниях" },
              {
                value: "archived",
                label: "Архив",
                description: "Остаётся в истории, но не участвует в кампаниях",
              },
            ]}
            onValueChange={(next) => setStatus(next as "active" | "archived")}
          />
        </div>
      </Modal>
    </div>
  );
}
