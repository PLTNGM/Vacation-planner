import { History } from "lucide-react";

import { formatWorkflowTime } from "@/features/manager-workflow";
import { cn } from "@/shared/lib/cn";
import { Button, Card, EmptyState, Skeleton, StatusChip, type StatusTone } from "@/shared/ui";

import {
  HISTORY_EVENT_TYPE_LABELS,
  HISTORY_SOURCE_LABELS,
  type HistoryEvent,
  type HistoryEventSource,
} from "../model/history";

const SOURCE_TONE: Record<HistoryEventSource, StatusTone> = {
  api: "dark",
  mock: "accentSoft",
  demo: "outline",
};

const SOURCE_DOT_CLASS: Record<HistoryEventSource, string> = {
  api: "bg-ink",
  mock: "bg-accent",
  demo: "bg-[#C08A00]",
};

export type HistoryTimelineCardProps = {
  events: readonly HistoryEvent[];
  totalEvents: number;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onRetry: () => void;
  hasActiveFilters: boolean;
  className?: string;
};

/** R7 · карточка таймлайна событий с источниками API / mock / макет. */
export function HistoryTimelineCard({
  events,
  totalEvents,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  hasActiveFilters,
  className,
}: HistoryTimelineCardProps) {
  return (
    <Card
      title="Таймлайн событий"
      subtitle={
        isLoading
          ? "Загрузка истории..."
          : `Показано событий: ${events.length} из ${totalEvents}`
      }
      count={events.length}
      className={cn("min-h-0 min-w-0", className)}
      bodyClassName="py-3"
    >
      {isLoading ? (
        <div className="flex flex-col gap-2" aria-label="Загрузка истории событий">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-20 w-full" />
          ))}
        </div>
      ) : isError ? (
        <div
          role="alert"
          className="flex flex-col items-start gap-2 rounded-[10px] border border-danger-border bg-danger-soft px-3.5 py-3"
        >
          <p className="text-[11.5px] leading-[15px] text-danger">
            {errorMessage ?? "Не удалось загрузить историю. Проверьте соединение и попробуйте снова."}
          </p>
          <Button variant="secondary" size="sm" className="h-8 text-[11px]" onClick={onRetry}>
            Повторить
          </Button>
        </div>
      ) : events.length === 0 ? (
        <EmptyState
          icon={<History size={28} strokeWidth={1.5} />}
          title="События не найдены"
          description={
            hasActiveFilters
              ? "Попробуйте изменить фильтры по типу события, автору или дате."
              : "Для выбранного объекта пока нет доступных событий."
          }
        />
      ) : (
        <ol aria-label="Таймлайн событий" className="space-y-2">
          {events.map((event) => (
            <li
              key={event.id}
              data-source={event.source}
              className="relative flex gap-3 rounded-[10px] border border-line-soft bg-surface-soft px-3.5 py-3"
            >
              <span
                aria-hidden
                className={cn(
                  "mt-1.5 h-2 w-2 shrink-0 rounded-pill",
                  SOURCE_DOT_CLASS[event.source],
                )}
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="text-[12px] leading-[15px] font-semibold text-ink">
                    {event.title}
                  </p>
                  <span className="shrink-0 text-[10.5px] leading-[13px] text-faint">
                    {formatWorkflowTime(event.createdAt)}
                  </span>
                </div>
                {event.description ? (
                  <p className="mt-1 text-[11px] leading-[15px] whitespace-pre-wrap text-ink-soft">
                    {event.description}
                  </p>
                ) : null}
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10.5px] leading-[13px] text-muted">
                  <span>Автор: {event.authorName}</span>
                  <span aria-hidden>·</span>
                  <span>{HISTORY_EVENT_TYPE_LABELS[event.type]}</span>
                  <StatusChip tone={SOURCE_TONE[event.source]} size="compact">
                    {HISTORY_SOURCE_LABELS[event.source]}
                  </StatusChip>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
