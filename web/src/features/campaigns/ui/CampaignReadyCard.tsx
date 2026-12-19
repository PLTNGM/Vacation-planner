import { Check } from "lucide-react";

import { formatLongDate, inclusiveDays } from "../lib/campaign";
import type { CampaignDraft } from "../model/campaign-data";
import { Button } from "@/shared/ui";

type CampaignReadyCardProps = {
  draft: CampaignDraft;
  groupsCount: number;
  calendarEdition: string;
  onPublish: () => void;
};

/** Правая карточка A8 «Готовность к публикации» (506 × 850). */
export function CampaignReadyCard({
  draft,
  groupsCount,
  calendarEdition,
  onPublish,
}: CampaignReadyCardProps) {
  const wishDays = inclusiveDays(draft.wishFrom, draft.wishTo) ?? 0;
  const approveDays = inclusiveDays(draft.approveFrom, draft.approveTo) ?? 0;

  const checks = [
    {
      title: `Календарь ${draft.year} загружен`,
      sub: calendarEdition,
    },
    {
      title: "Все контрольные группы привязаны",
      sub: `${groupsCount} из ${groupsCount} групп`,
    },
    {
      title: "Даты приёма и согласования заданы",
      sub: `${wishDays} и ${approveDays} дней`,
    },
    {
      title: "Правила настроены",
      sub: `${draft.minContinuous || "0"} дней · до ${draft.maxPeriods || "0"} периодов`,
    },
  ];

  const bullets = [
    "Сотрудники получат уведомление",
    "Руководители увидят заявки",
    "Изменения попадут в историю",
  ];

  return (
    <section className="flex flex-1 flex-col rounded-card border border-line bg-surface px-6 pt-5 pb-5">
      <h2 className="text-[18px] leading-[22px] font-bold text-ink">Готовность к публикации</h2>
      <p className="mt-1 text-[11.5px] leading-[14px] text-muted">
        {checks.length} из {checks.length} проверок пройдено
      </p>

      <ul className="mt-5 flex flex-col gap-3">
        {checks.map((check) => (
          <li key={check.title} className="flex items-start gap-3">
            <Check
              aria-hidden
              size={14}
              strokeWidth={2.2}
              className="mt-0.5 shrink-0 text-ink"
            />
            <div className="min-w-0">
              <p className="text-[12.5px] leading-[15px] font-medium text-ink">{check.title}</p>
              <p className="mt-1 text-[10.5px] leading-[13px] text-faint">{check.sub}</p>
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
        {formatLongDate(draft.wishTo)}, 23:59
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
        <Button fullWidth onClick={onPublish}>
          Опубликовать кампанию
        </Button>
        <p className="mt-3 text-[10.5px] leading-[13px] text-faint">
          Кампания станет активной сразу после публикации
        </p>
      </div>
    </section>
  );
}
