import { useMemo, useState } from "react";

import { Download, MoreHorizontal, Users } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { useToast } from "@/app/providers/useToast";
import { mockCampaign, mockGroups } from "@/mocks/dashboard";
import {
  Button,
  Card,
  EmptyState,
  KpiTile,
  SearchInput,
  StatusChip,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Table,
} from "@/shared/ui";

export function AdminDashboardPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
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
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-4 pt-0">
        <div>
          <h1 className="text-h1 font-bold text-ink">Мониторинг кампании</h1>
          <p className="mt-2 text-body text-muted">
            Кампания {mockCampaign.year} · приём пожеланий до {mockCampaign.intakeUntil.toLowerCase()}
          </p>
        </div>

        <Button variant="secondary" onClick={() => navigate("/admin/reports")}>
          <Download aria-hidden size={16} strokeWidth={1.5} className="text-ink" />
          Выгрузить в Excel
        </Button>
      </header>

      <div className="grid shrink-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile
          label="Сотрудников в кампании"
          value={mockCampaign.total}
          hint="3 контрольные группы"
          icon={<Users size={16} strokeWidth={1.5} />}
        />
        <KpiTile
          label="Заполнили пожелания"
          value={mockCampaign.filled}
          hint={`${mockCampaign.percent.toLocaleString("ru-RU")}% от штата`}
        />
        <KpiTile label="На проверке" value={0} hint="с 1 ноября" />
        <KpiTile
          label="Не заполнили"
          value={mockCampaign.total - mockCampaign.filled}
          hint={`дедлайн через ${mockCampaign.deadlineInDays} дней`}
          tone="dark"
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
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH className="pr-4">Группа</TH>
              <TH className="px-4">Участников</TH>
              <TH className="px-4">Ролей</TH>
              <TH className="px-4">Руководитель</TH>
              <TH className="px-4">В кампании</TH>
              <TH className="px-4">Статус</TH>
              <TH className="w-10 pl-4 text-right">
                <span className="sr-only">Действия</span>
              </TH>
            </TR>
          </THead>
          <TBody>
            {groups.map((group) => (
              <TR key={group.id}>
                <TD className="pr-4 text-table-name font-semibold text-ink">{group.name}</TD>
                <TD className="px-4">{group.members}</TD>
                <TD className="px-4">{group.roles}</TD>
                <TD className="px-4">{group.manager ?? "—"}</TD>
                <TD className="px-4">{group.inCampaign ? "Участвует" : "Не участвует"}</TD>
                <TD className="px-4">
                  <StatusChip tone={group.status === "active" ? "dark" : "muted"}>
                    {group.status === "active" ? "Активна" : "Архив"}
                  </StatusChip>
                </TD>
                <TD className="pl-4 text-right">
                  <button
                    type="button"
                    aria-label={`Действия: ${group.name}`}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-badge text-muted hover:bg-surface-muted hover:text-ink"
                    onClick={() =>
                      notify({
                        title: "Меню действий",
                        description: "Операции со строкой появятся вместе с CRUD-экраном.",
                        tone: "info",
                      })
                    }
                  >
                    <MoreHorizontal aria-hidden size={16} strokeWidth={1.6} />
                  </button>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>

        {groups.length === 0 ? (
          <EmptyState
            icon={<Users size={32} strokeWidth={1.5} />}
            title="Группы не найдены"
            description="Измените поисковый запрос или создайте новую контрольную группу."
          />
        ) : null}
      </Card>
    </div>
  );
}
