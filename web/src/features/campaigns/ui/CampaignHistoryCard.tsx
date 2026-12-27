import { CAMPAIGN_EVENT_TYPE_LABELS, getCampaignTrackedFieldLabel } from "@/entities/campaign";
import type { CampaignEventResponse } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";

import { formatDateTimeRu, isoToDisplayDate } from "../lib/campaign";

type CampaignHistoryCardProps = {
  events?: CampaignEventResponse[];
  adminNamesById?: ReadonlyMap<number, string>;
};

const DATE_FIELDS = new Set([
  "intake_start_date",
  "intake_end_date",
  "approval_start_date",
  "approval_end_date",
]);

function formatDiffValue(
  field: string,
  value: unknown,
  adminNamesById?: ReadonlyMap<number, string>,
): string {
  if (value === null || value === undefined) return "—";
  if (DATE_FIELDS.has(field) && typeof value === "string") {
    return isoToDisplayDate(value) || value;
  }
  if (field === "responsible_account_id" && typeof value === "number") {
    return adminNamesById?.get(value) ?? `#${value}`;
  }
  return String(value);
}

type CampaignFieldDiff = { old: unknown; new: unknown };

function isFieldDiff(value: unknown): value is CampaignFieldDiff {
  return typeof value === "object" && value !== null && "old" in value && "new" in value;
}

function formatReminderSummary(changes: Record<string, unknown>): string | null {
  const reminded = typeof changes.reminded_count === "number" ? changes.reminded_count : null;
  const skipped = typeof changes.skipped_count === "number" ? changes.skipped_count : null;
  if (reminded !== null && skipped !== null) {
    return `Получателей: ${reminded}, пропущено: ${skipped}`;
  }
  if (reminded !== null) {
    return `Получателей: ${reminded}`;
  }
  return null;
}

/** Нижняя карточка A8 «История кампании». */
export function CampaignHistoryCard({ events, adminNamesById }: CampaignHistoryCardProps) {
  const hasEvents = Boolean(events && events.length > 0);

  return (
    <section className="flex min-h-[128px] max-h-[260px] shrink-0 flex-col rounded-card border border-line bg-surface px-6 pt-4 pb-4">
      <h2 className="text-[13px] leading-4 font-bold text-ink">История кампании</h2>

      {hasEvents && events ? (
        <ul className="scrollbar-subtle mt-3 flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-1">
          {events.map((event, index) => {
            const changes = event.changes ?? {};
            const reminderSummary =
              event.event_type === "reminded" ? formatReminderSummary(changes) : null;
            const diffEntries =
              event.event_type === "reminded"
                ? []
                : Object.entries(changes).filter((entry): entry is [string, CampaignFieldDiff] =>
                    isFieldDiff(entry[1]),
                  );

            return (
              <li key={event.id} className="flex items-start gap-3">
                <span
                  aria-hidden
                  className={cn(
                    "mt-1.5 h-[7px] w-[7px] shrink-0 rounded-pill",
                    index === 0 ? "bg-accent" : "bg-line",
                  )}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5">
                    <p className="text-[11.5px] leading-[14px] font-semibold text-ink">
                      {CAMPAIGN_EVENT_TYPE_LABELS[event.event_type]}
                    </p>
                    <p className="text-[10.5px] leading-[13px] text-muted">
                      {formatDateTimeRu(event.created_at)} ·{" "}
                      {event.actor_display_name ?? "Система"}
                    </p>
                  </div>
                  {event.comment ? (
                    <p className="mt-1 text-[10.5px] leading-[13px] text-ink-soft">
                      Комментарий: {event.comment}
                    </p>
                  ) : null}
                  {reminderSummary ? (
                    <p className="mt-1 text-[10.5px] leading-[13px] text-muted">
                      {reminderSummary}
                    </p>
                  ) : null}
                  {diffEntries.length > 0 ? (
                    <ul className="mt-1 flex flex-col gap-0.5 text-[10.5px] leading-[13px] text-muted">
                      {diffEntries.map(([field, diff]) => (
                        <li key={field}>
                          {getCampaignTrackedFieldLabel(field)}:{" "}
                          {formatDiffValue(field, diff.old, adminNamesById)} →{" "}
                          {formatDiffValue(field, diff.new, adminNamesById)}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="mt-3 flex items-start gap-3">
          <span aria-hidden className="mt-1.5 h-[7px] w-[7px] shrink-0 rounded-pill bg-line" />
          <p className="text-[11.5px] leading-[15px] text-muted">
            События появятся после создания черновика кампании. Изменения параметров и жизненного
            цикла фиксируются в журнале.
          </p>
        </div>
      )}

      <div className="mt-3 border-t border-line-soft" />
      <p className="mt-2 text-[10px] leading-[12px] text-faint">
        После публикации изменения параметров требуют подтверждения и фиксируются в истории.
      </p>
    </section>
  );
}
