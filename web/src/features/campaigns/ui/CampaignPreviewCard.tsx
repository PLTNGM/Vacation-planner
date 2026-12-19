import { Bell, Check } from "lucide-react";

import type { CampaignDraft } from "../model/campaign-data";
import { formatLongDate } from "../lib/campaign";

type CampaignPreviewCardProps = {
  draft: CampaignDraft;
  employees: number;
  groups: number;
  datesValid: boolean;
};

/** Правая верхняя карточка A8 «Предпросмотр» (506 × 460). */
export function CampaignPreviewCard({
  draft,
  employees,
  groups,
  datesValid,
}: CampaignPreviewCardProps) {
  const checks = [
    `Календарь ${draft.year} загружен`,
    "Все контрольные группы привязаны",
    datesValid ? "Даты приёма и согласования заданы" : "Даты приёма и согласования не заданы",
    "Жёсткие правила настроены",
  ];

  return (
    <section className="flex shrink-0 flex-col rounded-card border border-line bg-surface px-6 pt-4 pb-4">
      <h2 className="text-[18px] leading-[22px] font-bold text-ink">Предпросмотр</h2>
      <p className="mt-1 text-[11.5px] leading-[14px] text-muted">Что попадёт в кампанию</p>

      <div className="mt-4 flex items-start gap-8">
        <div>
          <p className="text-[36px] leading-[44px] font-bold text-ink">{employees}</p>
          <p className="text-[10.5px] leading-[13px] text-muted">сотрудников</p>
        </div>
        <div>
          <p className="text-[36px] leading-[44px] font-bold text-ink">{groups}</p>
          <p className="text-[10.5px] leading-[13px] text-muted">контрольные группы</p>
        </div>
        <div>
          <p className="text-[36px] leading-[44px] font-bold text-accent">1</p>
          <p className="text-[10.5px] leading-[13px] text-muted">кампания</p>
        </div>
      </div>

      <ul className="mt-3 flex flex-col gap-2.5">
        {checks.map((check) => (
          <li key={check} className="flex items-center gap-2.5">
            <Check
              aria-hidden
              size={14}
              strokeWidth={2.2}
              className={datesValid ? "shrink-0 text-ink" : "shrink-0 text-accent-deep"}
            />
            <span className="text-[11.5px] leading-[14px] text-ink-soft">{check}</span>
          </li>
        ))}
      </ul>

      <div className="mt-3 flex items-center gap-2.5 rounded-control border border-accent-border bg-accent-soft px-4 py-2.5">
        <Bell aria-hidden size={16} strokeWidth={1.5} className="shrink-0 text-ink" />
        <div className="min-w-0">
          <p className="text-[11.5px] leading-[14px] font-semibold text-ink">
            Уведомления уйдут {employees} сотрудникам
          </p>
          <p className="mt-1 text-[10.5px] leading-[13px] text-ink-soft">
            Дедлайн приёма — {formatLongDate(draft.wishTo)}
          </p>
        </div>
      </div>

      <p className="mt-3 text-[10.5px] leading-[13px] text-faint">
        Кампания станет активной сразу после публикации
      </p>
    </section>
  );
}
