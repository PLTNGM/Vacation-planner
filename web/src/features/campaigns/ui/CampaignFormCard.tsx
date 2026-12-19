import { ChevronDown, Info } from "lucide-react";

import { CampaignDateInput } from "./CampaignDateInput";

import type { CampaignDatesErrors } from "../lib/campaign";
import type { CampaignDraft } from "../model/campaign-data";

type CampaignFormCardProps = {
  draft: CampaignDraft;
  errors: CampaignDatesErrors;
  onChange: (patch: Partial<CampaignDraft>) => void;
};

const LABEL = "text-[11.5px] leading-[14px] font-semibold text-muted";
const NUMERIC_INPUT =
  "h-11 w-[210px] rounded-control border border-line bg-surface px-3.5 text-[13px] text-ink placeholder:text-faint focus:border-accent focus:outline-none";

const ADMIN_OPTIONS = [
  { name: "Ярослав Вотинов", initials: "ЯВ" },
  { name: "Елена Морозова", initials: "ЕМ" },
];

/** Левая карточка A8 «Новая кампания»: основные поля, правила, администратор. */
export function CampaignFormCard({ draft, errors, onChange }: CampaignFormCardProps) {
  return (
    <section className="flex flex-1 flex-col rounded-card border border-line bg-surface px-6 pt-4 pb-4">
      <h2 className="text-[16px] leading-5 font-bold text-ink">Основные поля</h2>

      <div className="mt-2">
        <label className="flex flex-col gap-1.5">
          <span className={LABEL}>Год планирования</span>
          <span className="flex items-center gap-4">
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              value={draft.year}
              onChange={(event) =>
                onChange({ year: event.target.value.replace(/\D/g, "").slice(0, 4) })
              }
              className={NUMERIC_INPUT}
            />
            <span className="text-[10px] leading-[12px] text-faint">
              Следующий год · календарь загружен
            </span>
          </span>
        </label>
      </div>

      <div className="mt-2 grid grid-cols-[220px_220px] gap-x-[30px] gap-y-1">
        <CampaignDateInput
          label="Приём пожеланий · начало"
          value={draft.wishFrom}
          onChange={(wishFrom) => onChange({ wishFrom })}
        />
        <CampaignDateInput
          label="Окончание"
          value={draft.wishTo}
          onChange={(wishTo) => onChange({ wishTo })}
        />
        {errors.wishTo ? (
          <p className="col-span-2 text-micro text-danger">{errors.wishTo}</p>
        ) : null}

        <CampaignDateInput
          label="Согласование · начало"
          value={draft.approveFrom}
          onChange={(approveFrom) => onChange({ approveFrom })}
        />
        <CampaignDateInput
          label="Окончание"
          value={draft.approveTo}
          onChange={(approveTo) => onChange({ approveTo })}
        />
        {errors.approveTo ? (
          <p className="col-span-2 text-micro text-danger">{errors.approveTo}</p>
        ) : null}
      </div>

      <div className="mt-3 border-t border-line" />

      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_1px_minmax(0,1fr)] gap-x-6">
        <div>
          <h3 className="text-[16px] leading-5 font-bold text-ink">Жёсткие правила</h3>
          <p className="mt-1 text-[10.5px] leading-[13px] text-muted">
            Система проверяет и блокирует отправку
          </p>

          <label className="mt-3 flex flex-col gap-1.5">
            <span className={LABEL}>Минимальная непрерывная часть</span>
            <span className="flex items-center gap-3">
              <input
                type="text"
                inputMode="numeric"
                maxLength={2}
                value={draft.minContinuous}
                onChange={(event) =>
                  onChange({ minContinuous: event.target.value.replace(/\D/g, "").slice(0, 2) })
                }
                className={NUMERIC_INPUT}
              />
              <span className="text-[11.5px] leading-[14px] text-faint">календарных дней</span>
            </span>
          </label>
        </div>

        <div className="w-px bg-line" />

        <div>
          <h3 className="text-[16px] leading-5 font-bold text-ink">Мягкие правила</h3>
          <p className="mt-1 text-[10.5px] leading-[13px] text-muted">
            Рекомендация, не блокирует отправку
          </p>

          <label className="mt-3 flex flex-col gap-1.5">
            <span className={LABEL}>Максимум периодов в заявке</span>
            <span className="flex items-center gap-3">
              <input
                type="text"
                inputMode="numeric"
                maxLength={2}
                value={draft.maxPeriods}
                onChange={(event) =>
                  onChange({ maxPeriods: event.target.value.replace(/\D/g, "").slice(0, 2) })
                }
                className={NUMERIC_INPUT}
              />
              <span className="text-[11.5px] leading-[14px] text-faint">периода</span>
            </span>
          </label>
        </div>
      </div>

      <div className="mt-3 border-t border-line" />

      <div className="mt-4">
        <p className="text-[14px] leading-[17px] font-bold text-ink">
          Ответственный администратор
        </p>
        <div className="relative mt-2 w-full max-w-[458px]">
          <select
            aria-label="Ответственный администратор"
            value={draft.adminName}
            onChange={(event) => {
              const option = ADMIN_OPTIONS.find((item) => item.name === event.target.value);
              onChange({
                adminName: event.target.value,
                adminInitials: option?.initials ?? draft.adminInitials,
              });
            }}
            className="h-11 w-full appearance-none rounded-control border border-line bg-surface pr-10 pl-[52px] text-[13px] font-medium text-ink focus:border-accent focus:outline-none"
          >
            {ADMIN_OPTIONS.map((option) => (
              <option key={option.name} value={option.name}>
                {option.name}
              </option>
            ))}
          </select>
          <span className="pointer-events-none absolute top-1/2 left-2.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-pill bg-accent text-[10px] leading-[12px] font-bold text-ink">
            {draft.adminInitials}
          </span>
          <ChevronDown
            aria-hidden
            size={16}
            strokeWidth={1.8}
            className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-muted"
          />
        </div>
      </div>

      <p className="mt-5 flex items-start gap-2 text-[10.5px] leading-[15px] text-muted">
        <Info aria-hidden size={16} strokeWidth={1.5} className="mt-px shrink-0 text-muted" />
        Пересечения отпусков и доступность по ролям не проверяются системой. Руководители
        отслеживают их по диаграмме Ганта.
      </p>
    </section>
  );
}
