import { AlertCircle, AlertTriangle, Check } from "lucide-react";

import { CAMPAIGN_STATUS_META } from "@/entities/campaign";
import type { CampaignPreviewResponse } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import { Button } from "@/shared/ui";

import { formatLongDate, formatShortDateFromIso, inclusiveDays } from "../lib/campaign";

type CampaignReadyCardProps = {
  preview: CampaignPreviewResponse;
  isPublishing?: boolean;
  onPublish: () => void;
};

/** Правая карточка A8 «Готовность к публикации» (506 × 850). */
export function CampaignReadyCard({
  preview,
  isPublishing = false,
  onPublish,
}: CampaignReadyCardProps) {
  const { campaign } = preview;
  const wishDays = inclusiveDays(campaign.intake_start_date, campaign.intake_end_date) ?? 0;
  const approveDays = inclusiveDays(campaign.approval_start_date, campaign.approval_end_date) ?? 0;

  const checks = [
    {
      ok: preview.calendar_loaded,
      warn: !preview.calendar_loaded,
      title: preview.calendar_loaded
        ? `Календарь ${campaign.year} загружен`
        : `Календарь ${campaign.year} не загружен`,
      sub: preview.calendar_edition
        ? `Загружен ${formatShortDateFromIso(preview.calendar_edition.imported_at)}`
        : "Не блокирует публикацию — можно загрузить позже",
    },
    {
      ok: preview.active_groups_total > 0 && preview.unassigned_employees_count === 0,
      warn: preview.active_groups_total > 0 && preview.unassigned_employees_count > 0,
      title:
        preview.active_groups_total > 0
          ? "Активные контрольные группы готовы"
          : "Нет активных контрольных групп",
      sub:
        preview.active_groups_total === 0
          ? "Создайте хотя бы одну активную группу"
          : preview.unassigned_employees_count > 0
            ? `Групп: ${preview.active_groups_total} · вне групп: ${preview.unassigned_employees_count} сотр.`
            : `Групп: ${preview.active_groups_total} · все сотрудники распределены`,
    },
    {
      ok: preview.active_employees_total > 0 && preview.other_active_campaign_year === null && campaign.status === "draft",
      warn: false,
      title:
        preview.other_active_campaign_year !== null
          ? `Активна кампания за ${preview.other_active_campaign_year} год`
          : campaign.status !== "draft"
            ? `Статус кампании: ${CAMPAIGN_STATUS_META[campaign.status].label}`
            : "Сотрудники и уникальность активной кампании",
      sub:
        preview.other_active_campaign_year !== null
          ? "Завершите её перед публикацией новой"
          : `Активных сотрудников: ${preview.active_employees_total}`,
    },
    {
      ok: true,
      warn: false,
      title: "Даты приёма и согласования заданы",
      sub: `${wishDays} и ${approveDays} дн. · от ${campaign.min_continuous_days} дн., до ${campaign.max_periods} заявок`,
    },
  ];

  const passedCount = checks.filter((check) => check.ok).length;

  const bullets = [
    "Кампания станет активной для планирования",
    "Диагностика учтёт правила ТК РФ и ЛНД",
    "Изменения параметров попадут в историю",
  ];

  return (
    <section className="flex flex-1 flex-col rounded-card border border-line bg-surface px-6 pt-5 pb-5">
      <h2 className="text-[18px] leading-[22px] font-bold text-ink">Готовность к публикации</h2>
      <p className="mt-1 text-[11.5px] leading-[14px] text-muted">
        {passedCount} из {checks.length} проверок без замечаний
      </p>

      <ul className="mt-5 flex flex-col gap-3">
        {checks.map((check) => (
          <li key={check.title} className="flex items-start gap-3">
            {check.ok ? (
              <Check
                aria-hidden
                size={14}
                strokeWidth={2.2}
                className="mt-0.5 shrink-0 text-ink"
              />
            ) : check.warn ? (
              <AlertTriangle
                aria-hidden
                size={14}
                strokeWidth={2}
                className="mt-0.5 shrink-0 text-accent-deep"
              />
            ) : (
              <AlertCircle
                aria-hidden
                size={14}
                strokeWidth={2}
                className="mt-0.5 shrink-0 text-danger"
              />
            )}
            <div className="min-w-0">
              <p className="text-[12.5px] leading-[15px] font-medium text-ink">{check.title}</p>
              <p className="mt-1 text-[10.5px] leading-[13px] text-muted">{check.sub}</p>
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-4 border-t border-line" />

      <h3 className="mt-4 text-[14px] leading-[17px] font-bold text-ink">Публикация</h3>
      <p className="mt-1.5 text-[11px] leading-[14px] text-muted">
        После публикации сотрудники смогут вносить пожелания
      </p>

      <ul className="mt-4 flex flex-col gap-2">
        {bullets.map((bullet) => (
          <li key={bullet} className="flex items-center gap-2">
            <span aria-hidden className="h-1 w-1 shrink-0 rounded-pill bg-faint" />
            <span className="text-[11.5px] leading-[14px] text-ink-soft">{bullet}</span>
          </li>
        ))}
      </ul>

      <div className="mt-4 border-t border-line" />

      <p className="mt-4 text-[11.5px] leading-[14px] font-semibold text-muted">Дедлайн приёма</p>
      <p className="mt-1.5 text-[13px] leading-4 font-semibold text-ink">
        {formatLongDate(campaign.intake_end_date)}, 23:59
      </p>

      <div className="mt-5 rounded-button bg-accent-soft px-4 py-3.5">
        <p className="text-[12px] leading-[15px] font-semibold text-ink">
          Даты после публикации — только с подтверждением
        </p>
        <p className="mt-1 text-[10.5px] leading-[13px] text-muted">
          Изменения фиксируются в истории кампании
        </p>
      </div>

      <div className="mt-auto pt-5">
        <Button
          fullWidth
          disabled={!preview.can_publish || isPublishing}
          onClick={onPublish}
        >
          {isPublishing ? "Публикация..." : "Опубликовать кампанию"}
        </Button>
        <p
          className={cn(
            "mt-3 text-[10.5px] leading-[13px]",
            preview.can_publish ? "text-faint" : "text-danger",
          )}
        >
          {preview.can_publish
            ? "Кампания станет активной сразу после публикации"
            : preview.blocking_reasons[0] ?? "Публикация недоступна"}
        </p>
      </div>
    </section>
  );
}
