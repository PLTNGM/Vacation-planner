import type { CampaignDraft } from "../model/campaign-data";
import { formatLongDate } from "../lib/campaign";
import { Button, StatusChip } from "@/shared/ui";

type CampaignPublishCardProps = {
  draft: CampaignDraft;
  onPublish: () => void;
};

/** Правая нижняя карточка A8 «Публикация»: что произойдёт и кнопка публикации. */
export function CampaignPublishCard({ draft, onPublish }: CampaignPublishCardProps) {
  const bullets = [
    "Сотрудники получат уведомление",
    "Руководители увидят заявки",
    "Изменения попадут в историю",
  ];

  return (
    <section className="flex flex-1 flex-col rounded-card border border-line bg-surface px-6 pt-5 pb-5">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-[16px] leading-5 font-bold text-ink">Публикация</h2>
        <StatusChip tone="muted" className="min-w-[96px]">
          Черновик
        </StatusChip>
      </div>

      <p className="mt-3 text-[11.5px] leading-[14px] text-ink-soft">
        После публикации сотрудники смогут вносить пожелания.
      </p>

      <ul className="mt-4 flex flex-col gap-4">
        {bullets.map((bullet) => (
          <li key={bullet} className="flex items-center gap-2.5">
            <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-pill bg-accent" />
            <span className="text-[11.5px] leading-[14px] text-ink-soft">{bullet}</span>
          </li>
        ))}
      </ul>

      <div className="mt-4 border-t border-line" />

      <p className="mt-4 text-[10.5px] leading-[13px] text-muted">Дедлайн приёма</p>
      <p className="mt-1 text-[12px] leading-[15px] font-semibold text-ink">
        {formatLongDate(draft.wishTo)}, 23:59
      </p>

      <p className="mt-3 text-[10px] leading-[12px] text-faint">
        После публикации изменения фиксируются в истории
      </p>

      <div className="mt-auto pt-4">
        <Button fullWidth onClick={onPublish}>
          Опубликовать кампанию
        </Button>
      </div>
    </section>
  );
}
