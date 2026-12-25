import { Check } from "lucide-react";

import type { EmployeeBalancePreview } from "../model/useEmployeeForm";

import { formatDays, formatNumber } from "@/shared/lib/format";

type EmployeeBalanceCardProps = {
  year: number;
  balance: EmployeeBalancePreview;
};

/** Правая карточка A2 «Доступно в 2027»: годовая норма и остаток прошлых лет при создании. */
export function EmployeeBalanceCard({ year, balance }: EmployeeBalanceCardProps) {
  const rows = [
    { label: "Годовая норма отпуска", value: balance.annual },
    { label: "Остаток прошлых лет", value: balance.past },
  ];

  return (
    <section className="rounded-card border border-line bg-surface px-5 pb-3 pt-4">
      <h2 className="text-[16px] font-bold leading-5 text-ink">Доступно в {year}</h2>
      <p className="mt-0.5 text-[11.5px] leading-[14px] text-muted">
        Годовая норма и остаток прошлых лет
      </p>

      <p className="mt-2 text-[34px] font-bold leading-[40px] tracking-[-0.02em] text-ink">
        {formatDays(balance.total)}
      </p>

      <dl className="mt-2.5 flex flex-col gap-2.5">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-4">
            <dt className="text-[12.5px] leading-[16px] text-ink-soft">{row.label}</dt>
            <dd className="text-[12.5px] font-semibold leading-[16px] text-ink">
              {formatNumber(row.value)}
            </dd>
          </div>
        ))}
      </dl>

      <div className="mt-2.5 h-px bg-line" />

      <div className="mt-2.5 flex items-start gap-2.5 rounded-control bg-page p-3">
        <span className="flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-pill bg-accent">
          <Check aria-hidden size={12} strokeWidth={2.4} className="text-ink" />
        </span>
        <div className="min-w-0">
          <p className="text-[12px] font-semibold leading-[15px] text-ink">
            Данные попадут в кампанию {year}
          </p>
          <p className="mt-0.5 text-[10.5px] leading-[13px] text-muted">
            Расчёт — по производственному календарю
          </p>
        </div>
      </div>

      <p className="mt-2.5 text-[10.5px] leading-[13px] text-faint">
        Изменение нормы позже влияет только на будущие начисления — уже начисленные дни не
        пересчитываются.
      </p>
    </section>
  );
}
