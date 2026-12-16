import type { CampaignRecord } from "@/mocks/campaigns";
import { mockCampaigns } from "@/mocks/campaigns";
import { RowActionsMenu, SearchInput, StatTile, StatusChip } from "@/shared/ui";

const GRID = "col-span-full grid grid-cols-subgrid items-center gap-x-4";

type CampaignsListCardProps = {
  campaigns: CampaignRecord[];
  query: string;
  onQueryChange: (value: string) => void;
  onOpen: (campaign: CampaignRecord) => void;
  onPreview: (campaign: CampaignRecord) => void;
};

/** Карточка A8 «Кампании»: плитки сводки внутри карточки, поиск и таблица 80 px. */
export function CampaignsListCard({
  campaigns,
  query,
  onQueryChange,
  onOpen,
  onPreview,
}: CampaignsListCardProps) {
  const total = mockCampaigns.length;
  const draft = mockCampaigns.find((campaign) => campaign.status === "draft");
  const doneCount = mockCampaigns.filter((campaign) => campaign.status === "done").length;
  const employees = draft?.employees ?? 0;
  const campaignYearsDone = mockCampaigns
    .filter((campaign) => campaign.status === "done")
    .map((campaign) => campaign.year);

  return (
    <section className="flex min-h-0 flex-1 flex-col rounded-card border border-line bg-surface">
      <div className="grid shrink-0 grid-cols-1 gap-4 px-6 pt-5 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Всего кампаний" value={total} hint="в системе" />
        <StatTile
          label="Черновик"
          value={draft ? 1 : 0}
          hint={draft ? `${draft.year} · создана 15.09.2026` : "нет черновиков"}
        />
        <StatTile label="Сотрудников" value={employees} hint={`в кампании ${draft?.year ?? 2027}`} />
        <StatTile
          label="Завершено"
          value={doneCount}
          hint={
            campaignYearsDone.length > 0
              ? `${Math.min(...campaignYearsDone)}–${Math.max(...campaignYearsDone)}`
              : "—"
          }
        />
      </div>

      <div className="mt-5 flex shrink-0 flex-wrap items-center justify-between gap-4 px-6">
        <div className="flex items-baseline gap-2">
          <h2 className="text-[13px] leading-4 font-semibold text-ink">Все кампании</h2>
          <span className="text-[11px] leading-[13px] font-semibold text-faint">{total}</span>
        </div>

        <SearchInput
          className="h-9 w-[306px] text-[11.5px]"
          placeholder="Поиск по году"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
        />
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

            <ul className="contents [&>li+li]:border-t [&>li+li]:border-line-soft">
              {campaigns.map((campaign) => (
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
                      {campaign.note}
                    </span>
                  </span>
                  <span className="whitespace-nowrap text-[12px] leading-[15px] text-ink-soft">
                    {campaign.intake}
                  </span>
                  <span className="whitespace-nowrap text-[12px] leading-[15px] text-ink-soft">
                    {campaign.approval}
                  </span>
                  <span className="text-[12px] leading-[15px] font-medium text-ink-soft">
                    {campaign.employees}
                  </span>
                  <span className="text-[12px] leading-[15px] font-medium text-ink-soft">
                    {campaign.groups}
                  </span>
                  <span>
                    {campaign.status === "draft" ? (
                      <span className="inline-flex h-6 min-w-[96px] items-center justify-center rounded-button bg-accent-soft px-3 text-micro font-medium text-ink">
                        Черновик
                      </span>
                    ) : campaign.status === "active" ? (
                      <StatusChip tone="accent" className="min-w-[96px]">
                        Активна
                      </StatusChip>
                    ) : (
                      <StatusChip tone="muted" className="min-w-[104px]">
                        Завершена
                      </StatusChip>
                    )}
                  </span>
                  <span className="flex justify-end">
                    <RowActionsMenu
                      ariaLabel={`Действия: кампания ${campaign.year}`}
                      items={[
                        { label: "Открыть", onClick: () => onOpen(campaign) },
                        { label: "Предпросмотр", onClick: () => onPreview(campaign) },
                      ]}
                    />
                  </span>
                </li>
              ))}
            </ul>

            {campaigns.length === 0 ? (
              <p className="col-span-full px-6 py-10 text-center text-caption text-muted">
                Кампании не найдены
              </p>
            ) : null}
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
