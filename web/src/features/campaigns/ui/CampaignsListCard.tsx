import { CAMPAIGN_STATUS_META } from "@/entities/campaign";
import type { CampaignResponse, CampaignStatus } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import {
  Button,
  EmptyState,
  RowActionsMenu,
  type RowMenuItem,
  SearchInput,
  Select,
  Skeleton,
  StatTile,
  StatusChip,
} from "@/shared/ui";

import { formatRange, formatShortDateFromIso } from "../lib/campaign";

const GRID = "col-span-full grid grid-cols-subgrid items-center gap-x-4";

export type CampaignStatusFilter = CampaignStatus | "all";

type CampaignsListCardProps = {
  campaigns: CampaignResponse[];
  allCampaigns: CampaignResponse[];
  isLoading?: boolean;
  isError?: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  query: string;
  onQueryChange: (value: string) => void;
  statusFilter: CampaignStatusFilter;
  onStatusFilterChange: (value: CampaignStatusFilter) => void;
  onOpen: (campaign: CampaignResponse) => void;
  onPreview: (campaign: CampaignResponse) => void;
  onPublish?: (campaign: CampaignResponse) => void;
  onComplete?: (campaign: CampaignResponse) => void;
  onDelete?: (campaign: CampaignResponse) => void;
};

function getCampaignNote(campaign: CampaignResponse): string {
  if (campaign.status === "done" && campaign.completed_at) {
    return `Завершена ${formatShortDateFromIso(campaign.completed_at)}`;
  }
  if (campaign.status === "active" && campaign.published_at) {
    return `Опубликована ${formatShortDateFromIso(campaign.published_at)}`;
  }
  return `Создана ${formatShortDateFromIso(campaign.created_at)}`;
}

/** Карточка A8 «Кампании»: плитки сводки внутри карточки, поиск и таблица 80 px. */
export function CampaignsListCard({
  campaigns,
  allCampaigns,
  isLoading = false,
  isError = false,
  errorMessage,
  onRetry,
  query,
  onQueryChange,
  statusFilter,
  onStatusFilterChange,
  onOpen,
  onPreview,
  onPublish,
  onComplete,
  onDelete,
}: CampaignsListCardProps) {
  const total = allCampaigns.length;
  const drafts = allCampaigns.filter((campaign) => campaign.status === "draft");
  const latestDraft = drafts[0];
  const activeCampaign = allCampaigns.find((campaign) => campaign.status === "active");
  const doneCampaigns = allCampaigns.filter((campaign) => campaign.status === "done");
  const doneYears = doneCampaigns.map((campaign) => campaign.year);
  const focusCampaign = activeCampaign ?? latestDraft ?? allCampaigns[0];
  const employees = focusCampaign?.active_employees_total ?? 0;

  const doneHint =
    doneYears.length === 0
      ? "—"
      : Math.min(...doneYears) === Math.max(...doneYears)
        ? String(doneYears[0])
        : `${Math.min(...doneYears)}–${Math.max(...doneYears)}`;

  return (
    <section className="flex min-h-0 flex-1 flex-col rounded-card border border-line bg-surface">
      <div className="grid shrink-0 grid-cols-1 gap-4 px-6 pt-5 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Всего кампаний" value={total} hint="в системе" />
        <StatTile
          label="Черновик"
          value={drafts.length}
          hint={
            latestDraft
              ? `${latestDraft.year} · создана ${formatShortDateFromIso(latestDraft.created_at)}`
              : "нет черновиков"
          }
        />
        <StatTile
          label="Сотрудников"
          value={employees}
          hint={focusCampaign ? `в кампании ${focusCampaign.year}` : "нет кампаний"}
        />
        <StatTile label="Завершено" value={doneCampaigns.length} hint={doneHint} />
      </div>

      <div className="mt-5 flex shrink-0 flex-wrap items-center justify-between gap-4 px-6">
        <div className="flex items-baseline gap-2">
          <h2 className="text-[13px] leading-4 font-semibold text-ink">Все кампании</h2>
          <span className="text-[11px] leading-[13px] font-semibold text-faint">
            {campaigns.length}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Select
            aria-label="Статус кампаний"
            value={statusFilter}
            onChange={(event) => onStatusFilterChange(event.target.value as CampaignStatusFilter)}
            className="h-9 w-[170px] bg-surface-soft text-[12px]"
          >
            <option value="all">Все статусы</option>
            <option value="draft">Черновик</option>
            <option value="active">Активна</option>
            <option value="done">Завершена</option>
          </Select>

          <SearchInput
            className="h-9 w-[306px] text-[11.5px]"
            placeholder="Поиск по году"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
          />
        </div>
      </div>

      <div className="scrollbar-subtle mt-3 flex min-h-0 flex-1 flex-col overflow-y-auto px-6">
        <div className="scrollbar-subtle overflow-x-auto">
          <div className="grid grid-cols-[max-content_max-content_max-content_max-content_max-content_max-content_auto] justify-between">
            <div
              className={`${GRID} border-b border-line-soft pb-2 text-table-head font-bold whitespace-nowrap text-faint uppercase`}
            >
              <span>Кампания</span>
              <span>Приём пожеланий</span>
              <span>Согласование</span>
              <span>Сотрудников</span>
              <span>Групп</span>
              <span>Статус</span>
              <span className="text-right">
                <span className="sr-only">Действия</span>
              </span>
            </div>

            {isLoading ? (
              <div aria-label="Загрузка списка кампаний" className="contents">
                {Array.from({ length: 4 }).map((_, index) => (
                  <div
                    key={index}
                    className={cn(
                      GRID,
                      "h-[80px] border-b border-line-soft last:border-b-0",
                    )}
                  >
                    <Skeleton className="h-5 w-24" />
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-4 w-10" />
                    <Skeleton className="h-4 w-10" />
                    <Skeleton className="h-6 w-24" />
                    <Skeleton className="ml-auto h-7 w-7" />
                  </div>
                ))}
              </div>
            ) : isError ? (
              <EmptyState
                className="col-span-full"
                title="Не удалось загрузить кампании"
                description={errorMessage ?? "Проверьте соединение и попробуйте снова"}
                action={
                  onRetry ? (
                    <Button variant="secondary" onClick={onRetry}>
                      Повторить
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <>
                <ul className="contents [&>li+li]:border-t [&>li+li]:border-line-soft">
                  {campaigns.map((campaign) => {
                    const statusMeta = CAMPAIGN_STATUS_META[campaign.status];
                    const menuItems: RowMenuItem[] = [
                      { label: "Открыть", onClick: () => onOpen(campaign) },
                      { label: "Предпросмотр", onClick: () => onPreview(campaign) },
                    ];

                    if (campaign.status === "draft") {
                      if (onPublish) {
                        menuItems.push({
                          label: "Опубликовать",
                          onClick: () => onPublish(campaign),
                        });
                      }
                      if (onDelete) {
                        menuItems.push({
                          label: "Удалить",
                          tone: "danger",
                          onClick: () => onDelete(campaign),
                        });
                      }
                    } else if (campaign.status === "active" && onComplete) {
                      menuItems.push({
                        label: "Завершить",
                        onClick: () => onComplete(campaign),
                      });
                    }

                    return (
                      <li
                        key={campaign.id}
                        className={`${GRID} h-[80px] cursor-pointer transition-colors hover:bg-surface-soft`}
                        onClick={() => onOpen(campaign)}
                      >
                        <span className="flex flex-col">
                          <span className="text-[13px] leading-4 font-semibold text-ink">
                            {campaign.year}
                          </span>
                          <span className="mt-1 text-[10.5px] leading-[13px] text-faint">
                            {getCampaignNote(campaign)}
                          </span>
                        </span>
                        <span className="whitespace-nowrap text-[12px] leading-[15px] text-ink-soft">
                          {formatRange(campaign.intake_start_date, campaign.intake_end_date)}
                        </span>
                        <span className="whitespace-nowrap text-[12px] leading-[15px] text-ink-soft">
                          {formatRange(campaign.approval_start_date, campaign.approval_end_date)}
                        </span>
                        <span className="text-[12px] leading-[15px] font-medium text-ink-soft">
                          {campaign.active_employees_total}
                        </span>
                        <span className="text-[12px] leading-[15px] font-medium text-ink-soft">
                          {campaign.active_groups_total}
                        </span>
                        <span>
                          <StatusChip tone={statusMeta.tone} className="min-w-[96px]">
                            {statusMeta.label}
                          </StatusChip>
                        </span>
                        <span className="flex justify-end">
                          <RowActionsMenu
                            ariaLabel={`Действия: кампания ${campaign.year}`}
                            items={menuItems}
                          />
                        </span>
                      </li>
                    );
                  })}
                </ul>

                {campaigns.length === 0 ? (
                  <p className="col-span-full px-6 py-10 text-center text-caption text-muted">
                    Кампании не найдены
                  </p>
                ) : null}
              </>
            )}
          </div>
        </div>
      </div>

      <footer className="mx-6 flex shrink-0 items-center justify-between gap-2 border-t border-line py-3 text-[10.5px] leading-[13px]">
        <span className="text-muted">
          Показано {campaigns.length} из {total} кампаний
        </span>
        <span className="text-faint">Новая кампания создаётся как черновик</span>
      </footer>
    </section>
  );
}
