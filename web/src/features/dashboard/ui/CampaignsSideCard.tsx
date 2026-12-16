import { Bell, Plus } from "lucide-react";

import {
  mockDashboardCampaigns,
  mockMonitoringSummary,
} from "@/mocks/dashboard-monitoring";
import { cn } from "@/shared/lib/cn";

type CampaignsSideCardProps = {
  onCreate: () => void;
  onSelect: (year: number) => void;
  onRemind: () => void;
};

const STATUS_ROWS = [
  { label: "Согласовано", value: mockMonitoringSummary.approved, dot: "bg-ink" },
  { label: "На проверке", value: mockMonitoringSummary.review, dot: "bg-accent" },
  { label: "На доработке", value: mockMonitoringSummary.rework, dot: "bg-faint" },
  { label: "Черновик", value: mockMonitoringSummary.filled, dot: "bg-disabled" },
  { label: "Не заполнили", value: mockMonitoringSummary.missing, dot: "bg-line-muted" },
];

/** Левая карточка A9 «Кампании»: список кампаний, текущий сбор пожеланий и напоминание. */
export function CampaignsSideCard({ onCreate, onSelect, onRemind }: CampaignsSideCardProps) {
  const summary = mockMonitoringSummary;
  const percentLabel = summary.percent.toLocaleString("ru-RU");

  return (
    <section className="flex w-[296px] min-h-[max-content] shrink-0 flex-col rounded-card border border-line bg-surface px-5 pt-[clamp(13px,1.9vh,20px)] pb-[clamp(10px,1.5vh,16px)]">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10.5px] leading-[13px] font-bold tracking-[0.08em] text-faint uppercase">
          Кампании
        </p>
        <button
          type="button"
          onClick={onCreate}
          className="flex h-[22px] items-center gap-1 rounded-chip bg-page px-2 text-[11px] leading-[13px] font-semibold text-ink hover:bg-surface-muted"
        >
          <Plus aria-hidden size={10} strokeWidth={2.2} />
          Создать
        </button>
      </div>

      <div className="mt-2 flex flex-col gap-[clamp(5px,0.8vh,8px)]">
        {mockDashboardCampaigns.map((campaign) => (
          <button
            key={campaign.id}
            type="button"
            onClick={() => onSelect(campaign.year)}
            className={cn(
              "flex h-[clamp(48px,calc(7.22vh_-_14px),64px)] w-full items-center justify-between rounded-control border px-4 text-left transition-colors",
              campaign.active
                ? "border-ink bg-ink"
                : "border-line bg-surface hover:bg-surface-soft",
            )}
          >
            <span className="min-w-0">
              <span
                className={cn(
                  "block text-[16px] leading-[19px] font-bold",
                  campaign.active ? "text-onDark" : "text-ink",
                )}
              >
                {campaign.year}
              </span>
              <span
                className={cn(
                  "mt-2 block text-[11.5px] leading-[14px]",
                  campaign.active ? "text-onDark-muted" : "text-muted",
                )}
              >
                {campaign.stage}
              </span>
            </span>
            <span
              className={cn(
                "shrink-0 text-[12px] leading-[15px] font-bold",
                campaign.active ? "text-accent" : "text-ink-soft",
              )}
            >
              {campaign.percent}%
            </span>
          </button>
        ))}
      </div>

      <div className="mt-[clamp(10px,1.6vh,16px)] border-t border-line" />

      <p className="mt-[clamp(10px,1.6vh,16px)] text-[9.5px] leading-[11px] font-bold tracking-[0.08em] text-faint uppercase">
        Текущая кампания
      </p>

      <div className="mt-1 flex items-start gap-4">
        <p className="text-[clamp(26px,2.8vh,30px)] leading-[clamp(30px,3.4vh,36px)] font-bold text-ink">
          {percentLabel}%
        </p>
        <div className="pt-1">
          <p className="text-[11.5px] leading-[15px] font-medium text-muted">
            {summary.filled} из {summary.total}
          </p>
          <p className="mt-0.5 text-[11.5px] leading-[15px] font-semibold text-ink">
            +{summary.deltaWeek} за неделю
          </p>
        </div>
      </div>

      <div className="mt-2 h-1.5 overflow-hidden rounded-dot bg-line-muted">
        <div
          className="h-full rounded-dot bg-accent"
          style={{ width: `${summary.percent}%` }}
        />
      </div>

      <div className="mt-[clamp(10px,1.6vh,16px)] flex flex-col gap-[clamp(6px,0.9vh,11px)]">
        {STATUS_ROWS.map((row) => (
          <div key={row.label} className="flex items-center">
            <span aria-hidden className={cn("h-[7px] w-[7px] shrink-0 rounded-pill", row.dot)} />
            <span className="ml-2 text-[12px] leading-[15px] text-ink-soft">{row.label}</span>
            <span className="ml-auto text-[12px] leading-[15px] font-semibold text-ink">
              {row.value}
            </span>
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={onRemind}
        className="mt-[clamp(8px,1.1vh,12px)] flex h-[clamp(38px,4.4vh,44px)] w-full items-center justify-center gap-2 rounded-button bg-ink text-[12px] leading-[15px] font-bold text-onDark transition-colors hover:bg-dark-pill"
      >
        <Bell aria-hidden size={15} strokeWidth={1.7} />
        Напомнить {summary.missing} сотрудникам
      </button>

      <div className="mt-[clamp(10px,1.6vh,16px)] border-t border-line" />

      <p className="mt-[clamp(10px,1.6vh,16px)] text-[9.5px] leading-[11px] font-bold tracking-[0.08em] text-faint uppercase">
        Сроки кампании
      </p>

      <div className="mt-2 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11.5px] leading-[14px] text-muted">Приём пожеланий</span>
          <span className="text-[11.5px] leading-[15px] font-semibold text-ink">
            {summary.intakeRange}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11.5px] leading-[14px] text-muted">Согласование</span>
          <span className="text-[11.5px] leading-[15px] font-semibold text-ink">
            {summary.approvalRange}
          </span>
        </div>
      </div>
    </section>
  );
}
