import { AlertCircle, AlertTriangle, Check } from "lucide-react";

import { CAMPAIGN_STATUS_META } from "@/entities/campaign";
import type { CampaignPreviewResponse } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import { pluralize } from "@/shared/lib/format";
import { StatusChip } from "@/shared/ui";

import { formatRange, inclusiveDays } from "../lib/campaign";

type CampaignPreviewMainCardProps = {
  preview: CampaignPreviewResponse;
};

const TABLE_GRID =
  "grid grid-cols-[minmax(0,1.5fr)_110px_minmax(0,1.2fr)_80px_140px] items-center gap-x-4";

/** Левая карточка A8 «Предпросмотр кампании»: группы, даты и правила. */
export function CampaignPreviewMainCard({ preview }: CampaignPreviewMainCardProps) {
  const { campaign, groups, warnings, blocking_reasons: blockingReasons } = preview;
  const wishDays = inclusiveDays(campaign.intake_start_date, campaign.intake_end_date) ?? 0;
  const approveDays = inclusiveDays(campaign.approval_start_date, campaign.approval_end_date) ?? 0;
  const daysWord = (days: number) => pluralize(days, ["день", "дня", "дней"]);
  const groupsWord = pluralize(preview.active_groups_total, [
    "контрольная группа",
    "контрольные группы",
    "контрольных групп",
  ]);
  const rolesWord = pluralize(preview.roles_count, ["роль", "роли", "ролей"]);

  const blocks = [
    {
      label: "Приём пожеланий",
      value: formatRange(campaign.intake_start_date, campaign.intake_end_date),
      sub: `${wishDays} ${daysWord(wishDays)} · дедлайн 23:59`,
    },
    {
      label: "Согласование",
      value: formatRange(campaign.approval_start_date, campaign.approval_end_date),
      sub: `${approveDays} ${daysWord(approveDays)} · руководители`,
    },
    {
      label: "Правила ТК РФ",
      value: `${campaign.min_continuous_days} ${daysWord(campaign.min_continuous_days)}`,
      sub: "Минимальная непрерывная часть (диагностика)",
    },
    {
      label: "Правила ЛНД",
      value: `до ${campaign.max_periods} ${pluralize(campaign.max_periods, [
        "заявки",
        "заявок",
        "заявок",
      ])}`,
      sub: "Максимум заявок за год (диагностика)",
    },
  ];

  const hasBlocking = blockingReasons.length > 0;
  const hasWarnings = warnings.length > 0;

  return (
    <section className="flex flex-1 flex-col rounded-card border border-line bg-surface px-6 pt-4 pb-4">
      <h2 className="text-[18px] leading-[22px] font-bold text-ink">Что попадёт в кампанию</h2>
      <p className="mt-1 text-[11.5px] leading-[14px] text-muted">
        {preview.active_employees_total} сотрудников · {preview.active_groups_total} {groupsWord} ·{" "}
        {preview.roles_count} {rolesWord}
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

        {groups.length > 0 ? (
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
                  {group.active_members_count}
                </span>
                <span className="truncate text-[11.5px] leading-[14px] text-ink-soft">—</span>
                <span className="text-[11.5px] leading-[14px] font-medium text-ink-soft">
                  {group.roles_count}
                </span>
                <span>
                  <StatusChip tone="dark" className="min-w-[104px]">
                    В кампании
                  </StatusChip>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-4 text-[12px] text-muted">Активных контрольных групп нет</p>
        )}
      </div>

      <div className="mt-3 border-t border-line" />

      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[13px] leading-4 font-semibold text-ink">Даты и правила</h3>
        <p className="text-[11.5px] leading-[14px] text-muted">
          Ответственный · {campaign.responsible_display_name}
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

      <div
        className={cn(
          "mt-5 flex items-start gap-3 rounded-button px-6 py-4",
          hasBlocking ? "border border-danger-border bg-danger-soft" : "bg-accent-soft",
        )}
      >
        {hasBlocking ? (
          <AlertCircle aria-hidden size={16} strokeWidth={2.2} className="mt-0.5 shrink-0 text-danger" />
        ) : hasWarnings ? (
          <AlertTriangle
            aria-hidden
            size={16}
            strokeWidth={2.2}
            className="mt-0.5 shrink-0 text-accent-deep"
          />
        ) : (
          <Check aria-hidden size={16} strokeWidth={2.2} className="mt-0.5 shrink-0 text-ink" />
        )}

        <div className="min-w-0 flex-1">
          {hasBlocking ? (
            <>
              <p className="text-[12.5px] leading-[15px] font-semibold text-danger">
                Публикация невозможна ({blockingReasons.length})
              </p>
              <ul className="mt-1.5 flex flex-col gap-1 text-[10.5px] leading-[13px] text-ink-soft">
                {blockingReasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
                {warnings.map((warning) => (
                  <li key={warning.code}>{warning.message}</li>
                ))}
              </ul>
            </>
          ) : hasWarnings ? (
            <>
              <p className="text-[12.5px] leading-[15px] font-semibold text-ink">
                Охват кампании: {preview.active_employees_total} сотрудников (есть предупреждения)
              </p>
              <ul className="mt-1.5 flex flex-col gap-1 text-[10.5px] leading-[13px] text-muted">
                {warnings.map((warning) => (
                  <li key={warning.code}>{warning.message}</li>
                ))}
              </ul>
            </>
          ) : (
            <>
              <p className="text-[12.5px] leading-[15px] font-semibold text-ink">
                Все {preview.active_employees_total} сотрудников попадут в кампанию
              </p>
              <p className="mt-1.5 text-[10.5px] leading-[13px] text-muted">
                Сотрудников без контрольной группы нет · календарь {campaign.year} загружен ·
                активных групп: {preview.active_groups_total}
              </p>
            </>
          )}
        </div>
      </div>

      <p className="mt-4 text-[10.5px] leading-[13px] text-faint">
        {campaign.status === "draft"
          ? "Черновик не виден сотрудникам до публикации"
          : `Текущий статус: ${CAMPAIGN_STATUS_META[campaign.status].label}`}
      </p>
    </section>
  );
}
