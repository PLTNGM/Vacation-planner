import { CAMPAIGN_STATUS_META, type CampaignStatusMeta } from "@/entities/campaign";
import type { CampaignStatus } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import { Button, StatusChip } from "@/shared/ui";

import { formatLongDate } from "../lib/campaign";

type CampaignPublishCardProps = {
  status?: CampaignStatus;
  wishTo: string;
  approveTo?: string;
  canPublish?: boolean;
  blockingReasons?: string[];
  isSubmitting?: boolean;
  onPublish?: () => void;
  onComplete?: () => void;
};

type LifecycleSummaryStatus = Exclude<CampaignStatus, "draft">;

const LIFECYCLE_SUMMARY_CONFIG: Record<
  LifecycleSummaryStatus,
  {
    title: string;
    description: string;
    intakeLabel: string;
    note: string;
    pushNoteBottom: boolean;
  }
> = {
  active: {
    title: "Управление кампанией",
    description: "Кампания активна. Сотрудники подают пожелания, руководители согласуют график.",
    intakeLabel: "Дедлайн приёма",
    note: "Изменения параметров активной кампании требуют подтверждения и фиксируются в истории",
    pushNoteBottom: false,
  },
  done: {
    title: "Завершённая кампания",
    description: "Кампания переведена в архив и доступна только для чтения.",
    intakeLabel: "Окончание приёма",
    note: "Редактирование и повторная публикация завершённой кампании недоступны",
    pushNoteBottom: true,
  },
};

function renderLifecycleSummaryCard({
  status,
  statusMeta,
  formattedWishTo,
  formattedApproveTo,
  isSubmitting,
  onComplete,
}: {
  status: LifecycleSummaryStatus;
  statusMeta: CampaignStatusMeta;
  formattedWishTo: string;
  formattedApproveTo: string;
  isSubmitting: boolean;
  onComplete?: () => void;
}) {
  const config = LIFECYCLE_SUMMARY_CONFIG[status];

  return (
    <section className="flex flex-1 flex-col rounded-card border border-line bg-surface px-6 pt-5 pb-5">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-[16px] leading-5 font-bold text-ink">{config.title}</h2>
        <StatusChip tone={statusMeta.tone} className="min-w-[96px]">
          {statusMeta.label}
        </StatusChip>
      </div>

      <p className="mt-3 text-[11.5px] leading-[14px] text-ink-soft">{config.description}</p>

      <div className="mt-4 border-t border-line" />

      <p className="mt-4 text-[10.5px] leading-[13px] text-muted">{config.intakeLabel}</p>
      <p className="mt-1 text-[12px] leading-[15px] font-semibold text-ink">{formattedWishTo}</p>

      <p className="mt-3 text-[10.5px] leading-[13px] text-muted">Окончание согласования</p>
      <p className="mt-1 text-[12px] leading-[15px] font-semibold text-ink">
        {formattedApproveTo}
      </p>

      <p
        className={cn(
          config.pushNoteBottom ? "mt-auto pt-4" : "mt-3",
          "text-[10px] leading-[12px] text-faint",
        )}
      >
        {config.note}
      </p>

      {status === "active" && onComplete ? (
        <div className="mt-auto pt-4">
          <Button variant="secondary" fullWidth onClick={onComplete} disabled={isSubmitting}>
            Завершить кампанию
          </Button>
        </div>
      ) : null}
    </section>
  );
}

/** Правая нижняя карточка A8 «Публикация / Жизненный цикл». */
export function CampaignPublishCard({
  status = "draft",
  wishTo,
  approveTo,
  canPublish = true,
  blockingReasons = [],
  isSubmitting = false,
  onPublish,
  onComplete,
}: CampaignPublishCardProps) {
  const statusMeta = CAMPAIGN_STATUS_META[status];
  const formattedWishTo = formatLongDate(wishTo);
  const formattedApproveTo = approveTo ? formatLongDate(approveTo) : "—";

  if (status !== "draft") {
    return renderLifecycleSummaryCard({
      status,
      statusMeta,
      formattedWishTo,
      formattedApproveTo,
      isSubmitting,
      onComplete,
    });
  }

  const bullets = [
    "Кампания станет активной для планирования",
    "Диагностика учтёт правила ТК РФ и ЛНД",
    "Изменения попадут в историю кампании",
  ];

  return (
    <section className="flex flex-1 flex-col rounded-card border border-line bg-surface px-6 pt-5 pb-5">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-[16px] leading-5 font-bold text-ink">Публикация</h2>
        <StatusChip tone={statusMeta.tone} className="min-w-[96px]">
          {statusMeta.label}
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
        {formattedWishTo === "—" ? "—" : `${formattedWishTo}, 23:59`}
      </p>

      {blockingReasons.length > 0 ? (
        <p className="mt-3 text-[11px] leading-[14px] text-danger">{blockingReasons[0]}</p>
      ) : (
        <p className="mt-3 text-[10px] leading-[12px] text-faint">
          После публикации изменения фиксируются в истории
        </p>
      )}

      <div className="mt-auto pt-4">
        <Button
          fullWidth
          onClick={onPublish}
          disabled={!canPublish || isSubmitting || !onPublish}
        >
          {isSubmitting ? "Публикация..." : "Опубликовать кампанию"}
        </Button>
      </div>
    </section>
  );
}
