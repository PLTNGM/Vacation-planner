import { Check } from "lucide-react";

import { formatRange, inclusiveDays } from "../lib/campaign";
import type { CampaignDraft, CampaignPreviewGroup } from "../model/campaign-data";
import { pluralize } from "@/shared/lib/format";
import { StatusChip } from "@/shared/ui";

type CampaignPreviewMainCardProps = {
  draft: CampaignDraft;
  groups: CampaignPreviewGroup[];
  employees: number;
  rolesCount: number;
};

const TABLE_GRID =
  "grid grid-cols-[minmax(0,1.5fr)_110px_minmax(0,1.2fr)_80px_140px] items-center gap-x-4";

/** Левая карточка A8 «Предпросмотр кампании»: группы, даты и правила. */
export function CampaignPreviewMainCard({
  draft,
  groups,
  employees,
  rolesCount,
}: CampaignPreviewMainCardProps) {
  const wishDays = inclusiveDays(draft.wishFrom, draft.wishTo) ?? 0;
  const approveDays = inclusiveDays(draft.approveFrom, draft.approveTo) ?? 0;
  const daysWord = (days: number) => pluralize(days, ["день", "дня", "дней"]);

  const blocks = [
    {
      label: "Приём пожеланий",
      value: formatRange(draft.wishFrom, draft.wishTo),
      sub: `${wishDays} ${daysWord(wishDays)} · дедлайн 23:59`,
    },
    {
      label: "Согласование",
      value: formatRange(draft.approveFrom, draft.approveTo),
      sub: `${approveDays} ${daysWord(approveDays)} · руководители`,
    },
    {
      label: "Жёсткие правила",
      value: `${draft.minContinuous || "0"} ${daysWord(Number(draft.minContinuous) || 0)}`,
      sub: "Непрерывная часть отпуска",
    },
    {
      label: "Мягкие правила",
      value: `до ${draft.maxPeriods || "0"} периодов`,
      sub: "Максимум периодов в заявке",
    },
  ];

  return (
    <section className="flex flex-1 flex-col rounded-card border border-line bg-surface px-6 pt-4 pb-4">
      <h2 className="text-[18px] leading-[22px] font-bold text-ink">Что попадёт в кампанию</h2>
      <p className="mt-1 text-[11.5px] leading-[14px] text-muted">
        {employees} сотрудников · {groups.length} контрольные группы · {rolesCount} ролей
      </p>

      <h3 className="mt-3 text-[13px] leading-4 font-semibold text-ink">Контрольные группы</h3>

      <div className="mt-2">
        <div
          className={`${TABLE_GRID} border-b border-line-soft pb-2 text-table-head font-bold whitespace-nowrap text-faint uppercase`}
        >
          <span>Группа</span>
          <span>Сотрудников</span>
          <span>Руководитель</span>
          <span>Ролей</span>
          <span>Статус</span>
        </div>

        <ul>
          {groups.map((group) => (
            <li
              key={group.id}
              className={`${TABLE_GRID} h-[54px] border-b border-line-soft last:border-b-0`}
            >
              <span className="truncate text-[12.5px] leading-[15px] font-semibold text-ink">
                {group.name}
              </span>
              <span className="text-[11.5px] leading-[14px] font-medium text-ink-soft">
                {group.employees}
              </span>
              <span className="truncate text-[11.5px] leading-[14px] text-ink-soft">
                {group.manager}
              </span>
              <span className="text-[11.5px] leading-[14px] font-medium text-ink-soft">
                {group.roles}
              </span>
              <span>
                <StatusChip tone="dark" className="min-w-[104px]">
                  В кампании
                </StatusChip>
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-3 border-t border-line" />

      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[13px] leading-4 font-semibold text-ink">Даты и правила</h3>
        <p className="text-[11.5px] leading-[14px] text-muted">
          Ответственный · {draft.adminName}
        </p>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-x-[22px] gap-y-3">
        {blocks.map((block) => (
          <div key={block.label} className="h-[84px] rounded-card bg-surface-soft px-4 pt-3">
            <p className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
              {block.label}
            </p>
            <p className="mt-1 text-[13px] leading-4 font-semibold text-ink">{block.value}</p>
            <p className="mt-1 text-[10.5px] leading-[13px] text-muted">{block.sub}</p>
          </div>
        ))}
      </div>

      <div className="mt-3 border-t border-line" />

      <div className="mt-5 flex items-center gap-3 rounded-button bg-accent-soft px-6 py-4">
        <Check aria-hidden size={16} strokeWidth={2.2} className="shrink-0 text-ink" />
        <div className="min-w-0">
          <p className="text-[12.5px] leading-[15px] font-semibold text-ink">
            Все {employees} сотрудников попадут в кампанию
          </p>
          <p className="mt-1.5 text-[10.5px] leading-[13px] text-muted">
            Сотрудников без контрольной группы нет · календарь {draft.year} загружен · все группы
            привязаны
          </p>
        </div>
      </div>

      <p className="mt-4 text-[10.5px] leading-[13px] text-faint">
        Черновик не виден сотрудникам до публикации
      </p>
    </section>
  );
}
