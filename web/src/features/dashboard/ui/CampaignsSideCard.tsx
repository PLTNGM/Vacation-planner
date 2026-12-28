import { Bell, Plus } from "lucide-react";
import { useMemo } from "react";

import { CAMPAIGN_STATUS_META } from "@/entities/campaign";
import type { CampaignResponse } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import { formatDateShort } from "@/shared/lib/date";
import { formatNumber } from "@/shared/lib/format";

import type { MonitoringSummary } from "../model/monitoring";

type CampaignsSideCardProps = {
  selectedYear: number;
  campaigns: CampaignResponse[];
  summary: MonitoringSummary;
  onCreate: () => void;
  onSelect: (year: number) => void;
  onRemind: () => void;
  remindDisabled?: boolean;
  remindBusy?: boolean;
  remindLabel?: string;
  remindHint?: string | null;
};

/** Левая карточка A9 «Кампании»: список кампаний, текущая сводка и переход в раздел кампаний. */
export function CampaignsSideCard({
  selectedYear,
  campaigns,
  summary,
  onCreate,
  onSelect,
  onRemind,
  remindDisabled = false,
  remindBusy = false,
  remindLabel,
  remindHint = null,
}: CampaignsSideCardProps) {
  const sortedCampaigns = useMemo(
    () => [...campaigns].sort((a, b) => b.year - a.year),
    [campaigns],
  );
  const selectedCampaign = useMemo(
    () => sortedCampaigns.find((item) => item.year === selectedYear) ?? null,
    [sortedCampaigns, selectedYear],
  );

  const activeCount = summary.pendingEmployeesCount + summary.approvedEmployeesCount;
  const filledPercent =
    summary.activeEmployeesTotal > 0
      ? Math.round((activeCount / summary.activeEmployeesTotal) * 1000) / 10
      : 0;
  const percentLabel = formatNumber(filledPercent);
  const progressWidth = Math.min(100, Math.max(0, filledPercent));

  const statusRows = [
    { label: "Согласовано", value: summary.approvedEmployeesCount, dot: "bg-ink" },
    { label: "На согласовании", value: summary.pendingEmployeesCount, dot: "bg-accent" },
    { label: "Отклонены", value: summary.rejectedEmployeesCount, dot: "bg-faint" },
    { label: "Без заявок", value: summary.withoutActiveRequestsCount, dot: "bg-line-muted" },
  ];

  return (
    <section
      aria-label="Кампании"
      className="order-2 flex w-full flex-col rounded-card border border-line bg-surface px-4 pb-4 pt-4 min-[1440px]:order-1 min-[1440px]:min-h-[max-content] min-[1440px]:w-[260px] min-[1440px]:shrink-0 min-[1440px]:px-5 min-[1440px]:pb-[clamp(10px,1.5vh,16px)] min-[1440px]:pt-[clamp(13px,1.9vh,20px)] 2xl:w-[296px]"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10.5px] font-bold uppercase leading-[13px] tracking-[0.08em] text-faint">
          Кампании
        </p>
        <button
          type="button"
          onClick={onCreate}
          className="flex h-[22px] items-center gap-1 rounded-chip bg-page px-2 text-[11px] font-semibold leading-[13px] text-ink hover:bg-surface-muted"
        >
          <Plus aria-hidden size={10} strokeWidth={2.2} />
          Создать
        </button>
      </div>

      <div className="mt-4 flex flex-col gap-[clamp(5px,0.8vh,8px)]">
        {sortedCampaigns.length > 0 ? (
          sortedCampaigns.map((campaign) => {
            const isSelected = campaign.year === selectedYear;
            const stageLabel = CAMPAIGN_STATUS_META[campaign.status].label;
            const campaignPercent = isSelected
              ? Math.round(filledPercent)
              : Math.round(campaign.progress_percent);

            return (
              <button
                key={campaign.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelect(campaign.year)}
                className={cn(
                  "flex min-h-[52px] w-full items-center justify-between rounded-control border px-4 py-2 text-left transition-colors min-[1440px]:h-[clamp(48px,calc(7.22vh_-_14px),64px)] min-[1440px]:min-h-0 min-[1440px]:py-0",
                  isSelected ? "border-ink bg-ink" : "border-line bg-surface hover:bg-surface-soft",
                )}
              >
                <span className="min-w-0">
                  <span
                    className={cn(
                      "block text-[16px] font-bold leading-[19px]",
                      isSelected ? "text-onDark" : "text-ink",
                    )}
                  >
                    {campaign.year}
                  </span>
                  <span
                    className={cn(
                      "mt-2 block text-[11.5px] leading-[14px]",
                      isSelected ? "text-onDark-muted" : "text-muted",
                    )}
                  >
                    {stageLabel}
                  </span>
                </span>
                <span
                  className={cn(
                    "shrink-0 text-[12px] font-bold leading-[15px]",
                    isSelected ? "text-accent" : "text-ink-soft",
                  )}
                >
                  {campaignPercent}%
                </span>
              </button>
            );
          })
        ) : (
          <p className="rounded-control border border-dashed border-line px-4 py-3 text-[11.5px] leading-[15px] text-muted">
            Кампании не созданы
          </p>
        )}
      </div>

      {selectedCampaign ? (
        <>
          <div className="mt-[clamp(10px,1.6vh,16px)] border-t border-line" />

          <p className="mt-[clamp(10px,1.6vh,16px)] text-[9.5px] font-bold uppercase leading-[11px] tracking-[0.08em] text-faint">
            Текущая кампания
          </p>

          <div className="mt-1 flex items-start gap-4">
            <p className="text-[clamp(26px,2.8vh,30px)] font-bold leading-[clamp(30px,3.4vh,36px)] text-ink">
              {percentLabel}%
            </p>
            <div className="pt-1">
              <p className="text-[11.5px] font-medium leading-[15px] text-muted">
                {activeCount} из {summary.activeEmployeesTotal}
              </p>
              <p className="mt-0.5 text-[11.5px] font-semibold leading-[15px] text-ink">
                {selectedYear} год
              </p>
            </div>
          </div>

          <div className="mt-2 h-1.5 overflow-hidden rounded-dot bg-line-muted">
            <div className="h-full rounded-dot bg-accent" style={{ width: `${progressWidth}%` }} />
          </div>

          <div className="mt-[clamp(10px,1.6vh,16px)] flex flex-col gap-[clamp(6px,0.9vh,11px)]">
            {statusRows.map((row) => (
              <div key={row.label} className="flex items-center">
                <span
                  aria-hidden
                  className={cn("h-[7px] w-[7px] shrink-0 rounded-pill", row.dot)}
                />
                <span className="ml-2 text-[12px] leading-[15px] text-ink-soft">{row.label}</span>
                <span className="ml-auto text-[12px] font-semibold leading-[15px] text-ink">
                  {row.value}
                </span>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={onRemind}
            disabled={remindDisabled || remindBusy}
            className={cn(
              "mt-[clamp(8px,1.1vh,12px)] flex h-[clamp(34px,4vh,40px)] w-full items-center justify-center gap-2 rounded-button text-[12px] font-bold leading-[15px] transition-colors",
              remindDisabled || remindBusy
                ? "cursor-not-allowed bg-surface-muted text-muted"
                : "bg-ink text-onDark hover:bg-dark-pill",
            )}
          >
            <Bell aria-hidden size={15} strokeWidth={1.7} />
            {remindBusy
              ? "Отправляем…"
              : (remindLabel ?? `Напомнить ${summary.withoutActiveRequestsCount} сотрудникам`)}
          </button>
          {remindHint ? (
            <p className="mt-1.5 text-center text-[10.5px] leading-[13px] text-muted">
              {remindHint}
            </p>
          ) : null}
        </>
      ) : null}

      <div className="mt-auto pt-[clamp(10px,1.6vh,16px)]">
        <div className="border-t border-line" />

        <p className="mt-[clamp(10px,1.6vh,16px)] text-[9.5px] font-bold uppercase leading-[11px] tracking-[0.08em] text-faint">
          Сроки кампании
        </p>

        {selectedCampaign ? (
          <div className="mt-2 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] leading-[14px] text-muted">Приём пожеланий</span>
              <span className="whitespace-nowrap text-[11.5px] font-semibold leading-[15px] text-ink">
                {formatDateShort(selectedCampaign.intake_start_date)} –{" "}
                {formatDateShort(selectedCampaign.intake_end_date)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] leading-[14px] text-muted">Согласование</span>
              <span className="whitespace-nowrap text-[11.5px] font-semibold leading-[15px] text-ink">
                {formatDateShort(selectedCampaign.approval_start_date)} –{" "}
                {formatDateShort(selectedCampaign.approval_end_date)}
              </span>
            </div>
          </div>
        ) : (
          <div className="mt-2 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] leading-[14px] text-muted">Приём пожеланий</span>
              <span className="text-[11.5px] font-semibold leading-[15px] text-ink">—</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] leading-[14px] text-muted">Согласование</span>
              <span className="text-[11.5px] font-semibold leading-[15px] text-ink">—</span>
            </div>
            <p className="text-[11.5px] leading-[15px] text-muted">
              Кампания на {selectedYear} год не создана
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
