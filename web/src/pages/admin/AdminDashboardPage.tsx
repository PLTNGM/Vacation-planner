import { useMemo, useState } from "react";

import { Download, Users } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { mockCampaign, mockGroups } from "@/mocks/dashboard";
import {
  Button,
  Card,
  EmptyState,
  RowActionsMenu,
  SearchInput,
  StatTile,
  StatusChip,
} from "@/shared/ui";

/**
 * Колонки таблицы: ширина колонок определяется их содержимым (самое длинное
 * название группы, имя руководителя), а свободное место равномерно делится
 * между колонками через `justify-between`.
 */
const GRID = "col-span-full grid grid-cols-subgrid items-center gap-x-4";

/**
 * A9 · Дашборд администратора (`/admin`). Раскладка и типографика те же,
 * что на списке сотрудников: плитки `StatTile` 84 px, карточка с поиском,
 * строки таблицы 50 px (имя 12.5, значения 12), меню «⋯» в последней колонке.
 */
export function AdminDashboardPage() {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");

  const groups = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return mockGroups;
    return mockGroups.filter(
      (group) =>
        group.name.toLowerCase().includes(normalized) ||
        (group.manager ?? "").toLowerCase().includes(normalized),
    );
  }, [query]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-h1 font-bold text-ink">Мониторинг кампании</h1>
          <p className="mt-2 text-body text-muted">
            Кампания {mockCampaign.year} · приём пожеланий до{" "}
            {mockCampaign.intakeUntil.toLowerCase()}
          </p>
        </div>

        <Button variant="secondary" onClick={() => navigate("/admin/reports")}>
          <Download aria-hidden size={16} strokeWidth={1.5} className="text-ink" />
          Выгрузить в Excel
        </Button>
      </header>

      <div className="grid shrink-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Сотрудников в кампании"
          value={mockCampaign.total}
          hint="3 контрольные группы"
        />
        <StatTile
          label="Заполнили пожелания"
          value={mockCampaign.filled}
          hint={`${mockCampaign.percent.toLocaleString("ru-RU")}% от штата`}
        />
        <StatTile label="На проверке" value={0} hint="с 1 ноября" />
        <StatTile
          label="Не заполнили"
          value={mockCampaign.total - mockCampaign.filled}
          hint={`дедлайн через ${mockCampaign.deadlineInDays} дней`}
        />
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
              Сотрудник может входить в несколько контрольных групп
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
                <li key={group.id} className={`${GRID} h-[50px]`}>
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
                icon={<Users size={32} strokeWidth={1.5} />}
                title="Группы не найдены"
                description="Измените поисковый запрос или создайте новую контрольную группу."
              />
            ) : null}
          </div>
        </div>
      </Card>
    </div>
  );
}
