import { AlertTriangle, Check, Info } from "lucide-react";

import type { CampaignStatus } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";

import { formatLongDate } from "../lib/campaign";

type CampaignPreviewCardProps = {
  yearLabel: string;
  wishTo: string;
  minContinuous: string;
  maxPeriods: string;
  employees: number;
  groups: number;
  datesValid: boolean;
  rulesValid: boolean;
  calendarLoaded: boolean;
  calendarLoading?: boolean;
  status?: CampaignStatus;
  unassignedEmployeesCount?: number;
  blockingReasons?: string[];
};

/** Правая верхняя карточка A8 «Предпросмотр» (506 × 460). */
export function CampaignPreviewCard({
  yearLabel,
  wishTo,
  minContinuous,
  maxPeriods,
  employees,
  groups,
  datesValid,
  rulesValid,
  calendarLoaded,
  calendarLoading = false,
  status = "draft",
  unassignedEmployeesCount,
  blockingReasons = [],
}: CampaignPreviewCardProps) {
  const displayYear = yearLabel.trim() || "—";
  const checks = [
    {
      label: calendarLoading
        ? `Проверка календаря ${displayYear}...`
        : calendarLoaded
          ? `Календарь ${displayYear} загружен`
          : `Календарь ${displayYear} не загружен (предупреждение)`,
      ok: calendarLoaded,
    },
    {
      label:
        groups > 0
          ? `Активных контрольных групп: ${groups}`
          : "Нет активных контрольных групп",
      ok: groups > 0,
    },
    {
      label: datesValid
        ? "Даты приёма и согласования заданы"
        : "Даты приёма и согласования не заданы",
      ok: datesValid,
    },
    {
      label: rulesValid
        ? `Правила ТК РФ и ЛНД: от ${minContinuous || "0"} дн., до ${maxPeriods || "0"} заявок`
        : "Проверьте параметры правил ТК РФ и ЛНД",
      ok: rulesValid,
    },
  ];

  const hasBlocking = blockingReasons.length > 0;
  const footerNote =
    status === "active"
      ? "Кампания активна — сотрудники подают пожелания"
      : status === "done"
        ? "Кампания завершена — данные доступны только для чтения"
        : "Черновик не виден сотрудникам до публикации";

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
          <li key={check.label} className="flex items-center gap-2.5">
            {check.ok ? (
              <Check aria-hidden size={14} strokeWidth={2.2} className="shrink-0 text-ink" />
            ) : (
              <AlertTriangle
                aria-hidden
                size={14}
                strokeWidth={2}
                className="shrink-0 text-accent-deep"
              />
            )}
            <span className="text-[11.5px] leading-[14px] text-ink-soft">{check.label}</span>
          </li>
        ))}
      </ul>

      <div
        className={cn(
          "mt-3 flex items-center gap-2.5 rounded-control border px-4 py-2.5",
          hasBlocking
            ? "border-danger-border bg-danger-soft"
            : "border-accent-border bg-accent-soft",
        )}
      >
        <Info
          aria-hidden
          size={16}
          strokeWidth={1.5}
          className={cn("shrink-0", hasBlocking ? "text-danger" : "text-ink")}
        />
        <div className="min-w-0">
          {hasBlocking ? (
            <>
              <p className="text-[11.5px] leading-[14px] font-semibold text-danger">
                Публикация заблокирована
              </p>
              <p className="mt-1 text-[10.5px] leading-[13px] text-ink-soft">
                {blockingReasons[0]}
              </p>
            </>
          ) : (
            <>
              <p className="text-[11.5px] leading-[14px] font-semibold text-ink">
                Охват: {employees} сотрудников в {groups} группах
              </p>
              <p className="mt-1 text-[10.5px] leading-[13px] text-ink-soft">
                {unassignedEmployeesCount && unassignedEmployeesCount > 0
                  ? `Вне контрольных групп: ${unassignedEmployeesCount} · дедлайн приёма — ${formatLongDate(wishTo)}`
                  : `Дедлайн приёма — ${formatLongDate(wishTo)}`}
              </p>
            </>
          )}
        </div>
      </div>

      <p className="mt-3 text-[10.5px] leading-[13px] text-faint">{footerNote}</p>
    </section>
  );
}
