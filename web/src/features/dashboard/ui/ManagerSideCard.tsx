import { ChevronRight, Layers } from "lucide-react";

import { CAMPAIGN_STATUS_META } from "@/entities/campaign";
import type { CampaignResponse, ControlGroupListItemResponse } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import { formatDateShort } from "@/shared/lib/date";
import { pluralize } from "@/shared/lib/format";
import { StatusChip } from "@/shared/ui";

type ManagerSideCardProps = {
  selectedYear: number;
  campaign: CampaignResponse | null;
  groups: ControlGroupListItemResponse[];
  isGroupsLoading: boolean;
  isGroupsError: boolean;
  hasActiveCampaign: boolean;
  onOpenGroup: (groupId: number) => void;
};

/** Левая карточка R1: сводка кампании и список доступных руководителю контрольных групп. */
export function ManagerSideCard({
  selectedYear,
  campaign,
  groups,
  isGroupsLoading,
  isGroupsError,
  hasActiveCampaign,
  onOpenGroup,
}: ManagerSideCardProps) {
  const statusMeta = campaign ? CAMPAIGN_STATUS_META[campaign.status] : null;

  return (
    <section
      aria-label="Кампания и контрольные группы"
      className="order-2 flex w-full flex-col rounded-card border border-line bg-surface px-4 pb-4 pt-4 min-[1440px]:order-1 min-[1440px]:min-h-[max-content] min-[1440px]:w-[260px] min-[1440px]:shrink-0 min-[1440px]:px-5 min-[1440px]:pb-[clamp(10px,1.5vh,16px)] min-[1440px]:pt-[clamp(13px,1.9vh,20px)] 2xl:w-[296px]"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10.5px] font-bold uppercase leading-[13px] tracking-[0.08em] text-faint">
          Кампания
        </p>
        {statusMeta ? (
          <StatusChip tone={statusMeta.tone} size="compact">
            {statusMeta.label}
          </StatusChip>
        ) : null}
      </div>

      {campaign ? (
        <>
          <p className="mt-1 text-[clamp(26px,2.8vh,30px)] font-bold leading-[clamp(30px,3.4vh,36px)] text-ink">
            {campaign.year}
          </p>
          <div className="mt-2 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] leading-[14px] text-muted">Приём пожеланий</span>
              <span className="whitespace-nowrap text-[11.5px] font-semibold leading-[15px] text-ink">
                {formatDateShort(campaign.intake_start_date)} –{" "}
                {formatDateShort(campaign.intake_end_date)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] leading-[14px] text-muted">Согласование</span>
              <span className="whitespace-nowrap text-[11.5px] font-semibold leading-[15px] text-ink">
                {formatDateShort(campaign.approval_start_date)} –{" "}
                {formatDateShort(campaign.approval_end_date)}
              </span>
            </div>
          </div>
        </>
      ) : (
        <p className="mt-2 text-[11.5px] leading-[15px] text-muted">
          Кампания на {selectedYear} год не создана
        </p>
      )}

      {!hasActiveCampaign ? (
        <p
          role="status"
          className="mt-3 rounded-control border border-line bg-surface-soft px-3 py-2 text-[11.5px] leading-[15px] text-muted"
        >
          Активная кампания не запущена — доступен просмотр прошлых периодов.
        </p>
      ) : null}

      <div className="mt-[clamp(10px,1.6vh,16px)] border-t border-line" />

      <div className="mt-[clamp(10px,1.6vh,16px)] flex items-center justify-between gap-2">
        <p className="text-[9.5px] font-bold uppercase leading-[11px] tracking-[0.08em] text-faint">
          Мои контрольные группы
        </p>
        {!isGroupsLoading && !isGroupsError ? (
          <span className="text-[11px] font-semibold leading-[14px] text-muted">
            {groups.length}
          </span>
        ) : null}
      </div>

      {isGroupsLoading ? (
        <p className="mt-3 text-[11.5px] leading-[15px] text-muted">Загрузка групп...</p>
      ) : isGroupsError ? (
        <p className="mt-3 text-[11.5px] leading-[15px] text-muted">
          Не удалось загрузить контрольные группы
        </p>
      ) : groups.length > 0 ? (
        <ul className="scrollbar-subtle mt-2 flex max-h-[280px] flex-col gap-1.5 overflow-y-auto pr-0.5">
          {groups.map((group) => (
            <li key={group.id}>
              <button
                type="button"
                onClick={() => onOpenGroup(group.id)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-control border border-line bg-surface px-3 py-2.5 text-left transition-colors",
                  "hover:border-ink-soft hover:bg-surface-soft",
                )}
              >
                <span
                  aria-hidden
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-page text-ink"
                >
                  <Layers size={15} strokeWidth={1.5} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-semibold leading-[15px] text-ink">
                    {group.name}
                  </span>
                  <span className="mt-0.5 block text-[10.5px] leading-[13px] text-muted">
                    {group.active_members_count}{" "}
                    {pluralize(group.active_members_count, [
                      "сотрудник",
                      "сотрудника",
                      "сотрудников",
                    ])}
                  </span>
                </span>
                <ChevronRight
                  aria-hidden
                  size={15}
                  strokeWidth={1.6}
                  className="shrink-0 text-muted"
                />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 rounded-control border border-dashed border-line px-3 py-3 text-[11.5px] leading-[15px] text-muted">
          Контрольные группы не назначены. Обратитесь к администратору.
        </p>
      )}
    </section>
  );
}
