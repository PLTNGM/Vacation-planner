type CampaignHistoryCardProps = {
  adminName: string;
  published: boolean;
};

/** Нижняя карточка A8 «История кампании» (1010 × 144). */
export function CampaignHistoryCard({ adminName, published }: CampaignHistoryCardProps) {
  return (
    <section className="flex h-[128px] shrink-0 flex-col rounded-card border border-line bg-surface px-6 pt-4">
      <h2 className="text-[13px] leading-4 font-bold text-ink">История кампании</h2>

      <div className="mt-3 flex items-start gap-3">
        <span aria-hidden className="mt-1.5 h-[7px] w-[7px] shrink-0 rounded-pill bg-accent" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5">
            <p className="text-[11.5px] leading-[14px] font-semibold text-ink">
              {published ? "Кампания опубликована" : "Черновик создан"}
            </p>
            <p className="text-[10.5px] leading-[13px] text-muted">
              {published
                ? `сегодня · ${adminName}`
                : `8 декабря, 14:20 · ${adminName}`}
            </p>
          </div>
        </div>
      </div>

      <div className="mt-2 flex items-start gap-3">
        <span aria-hidden className="mt-1.5 h-[7px] w-[7px] shrink-0 rounded-pill bg-line" />
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5">
          <p className="text-[11.5px] leading-[14px] font-semibold text-ink">
            {published
              ? "Уведомления отправлены сотрудникам и руководителям"
              : "Публикация ожидает подтверждения"}
          </p>
          <p className="text-[10.5px] leading-[13px] text-muted">
            После публикации изменения фиксируются в истории
          </p>
        </div>
      </div>

      <div className="mt-3 border-t border-line-soft" />
      <p className="mt-2 text-[10px] leading-[12px] text-faint">
        Основные даты можно изменить только с подтверждением.
      </p>
    </section>
  );
}
