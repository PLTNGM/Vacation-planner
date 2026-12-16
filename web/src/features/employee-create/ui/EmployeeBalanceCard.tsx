import { Check } from "lucide-react";

import type { VacationBalance } from "../model/useEmployeeForm";

import { formatDays, formatNumber } from "@/shared/lib/format";

type EmployeeBalanceCardProps = {
  year: number;
  balance: VacationBalance;
};

/** Правая карточка A2 «Доступно в 2027»: разбивка по нормам и итог на карточке сотрудника. */
export function EmployeeBalanceCard({ year, balance }: EmployeeBalanceCardProps) {
  const rows = [
    { label: "Основной отпуск", value: balance.main },
    { label: "Дополнительный отпуск", value: balance.extra },
    { label: "За ненормированный день", value: balance.nrd },
    { label: "Остаток прошлых лет", value: balance.past },
  ];

  return (
    <section className="rounded-card border border-line bg-surface px-5 pt-4 pb-3">
      <h2 className="text-[16px] leading-5 font-bold text-ink">Доступно в {year}</h2>
      <p className="mt-0.5 text-[11.5px] leading-[14px] text-muted">
        С учётом остатка прошлых лет
      </p>

      <p className="mt-2 text-[34px] leading-[40px] font-bold tracking-[-0.02em] text-ink">
        {formatDays(balance.total)}
      </p>

      <dl className="mt-2.5 flex flex-col gap-2.5">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-4">
            <dt className="text-[12.5px] leading-[16px] text-ink-soft">{row.label}</dt>
            <dd className="text-[12.5px] leading-[16px] font-semibold text-ink">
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
          <p className="text-[12px] leading-[15px] font-semibold text-ink">
            Данные попадут в кампанию {year}
          </p>
          <p className="mt-0.5 text-[10.5px] leading-[13px] text-muted">
            Расчёт — по производственному календарю
          </p>
        </div>
      </div>

      <p className="mt-2.5 text-[10.5px] leading-[13px] text-faint">
        Нормы можно изменить позже в карточке сотрудника
      </p>
    </section>
  );
}
