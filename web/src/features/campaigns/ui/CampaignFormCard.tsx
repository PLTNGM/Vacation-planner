import { ChevronDown, Info } from "lucide-react";

import { cn } from "@/shared/lib/cn";

import type { CampaignFormErrors } from "../lib/campaign";
import type { CampaignAdminOption, CampaignDraft } from "../model/campaign-data";
import { CampaignDateInput } from "./CampaignDateInput";

type CampaignFormCardProps = {
  draft: CampaignDraft;
  errors: CampaignFormErrors;
  adminOptions: CampaignAdminOption[];
  selectedResponsibleId: string;
  calendarHint: string;
  disabled?: boolean;
  yearDisabled?: boolean;
  onChange: (patch: Partial<CampaignDraft>) => void;
};

const LABEL = "text-[11.5px] leading-[14px] font-semibold text-muted";
const NUMERIC_INPUT =
  "h-11 w-[210px] rounded-control border border-line bg-surface px-3.5 text-[13px] text-ink placeholder:text-faint focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:bg-surface-soft disabled:text-muted";

/** Левая карточка A8 «Настройка кампании»: основные поля, диагностика ТК РФ / ЛНД, администратор. */
export function CampaignFormCard({
  draft,
  errors,
  adminOptions,
  selectedResponsibleId,
  calendarHint,
  disabled = false,
  yearDisabled = false,
  onChange,
}: CampaignFormCardProps) {
  const selectedAdmin = adminOptions.find((option) => option.id === selectedResponsibleId);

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
              disabled={disabled || yearDisabled}
              aria-invalid={errors.year ? true : undefined}
              onChange={(event) =>
                onChange({ year: event.target.value.replace(/\D/g, "").slice(0, 4) })
              }
              className={cn(NUMERIC_INPUT, errors.year && "border-danger")}
            />
            <span className="text-[10px] leading-[12px] text-muted">{calendarHint}</span>
          </span>
          {errors.year ? <span className="text-micro text-danger">{errors.year}</span> : null}
        </label>
      </div>

      <div className="mt-2 grid grid-cols-[220px_220px] gap-x-[30px] gap-y-1">
        <CampaignDateInput
          label="Приём пожеланий · начало"
          value={draft.wishFrom}
          error={errors.wishFrom}
          disabled={disabled}
          onChange={(wishFrom) => onChange({ wishFrom })}
        />
        <CampaignDateInput
          label="Окончание"
          value={draft.wishTo}
          error={errors.wishTo}
          disabled={disabled}
          onChange={(wishTo) => onChange({ wishTo })}
        />

        <CampaignDateInput
          label="Согласование · начало"
          value={draft.approveFrom}
          error={errors.approveFrom}
          disabled={disabled}
          onChange={(approveFrom) => onChange({ approveFrom })}
        />
        <CampaignDateInput
          label="Окончание"
          value={draft.approveTo}
          error={errors.approveTo}
          disabled={disabled}
          onChange={(approveTo) => onChange({ approveTo })}
        />
      </div>

      <div className="mt-3 border-t border-line" />

      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_1px_minmax(0,1fr)] gap-x-6">
        <div>
          <h3 className="text-[16px] leading-5 font-bold text-ink">Правила ТК РФ</h3>
          <p className="mt-1 text-[10.5px] leading-[13px] text-muted">
            Диагностическое предупреждение без блокировки отправки заявки
          </p>

          <label className="mt-3 flex flex-col gap-1.5">
            <span className={LABEL}>Минимальная непрерывная часть</span>
            <span className="flex items-center gap-3">
              <input
                type="text"
                inputMode="numeric"
                maxLength={3}
                value={draft.minContinuous}
                disabled={disabled}
                aria-invalid={errors.minContinuous ? true : undefined}
                onChange={(event) =>
                  onChange({
                    minContinuous: event.target.value.replace(/\D/g, "").slice(0, 3),
                  })
                }
                className={cn(NUMERIC_INPUT, errors.minContinuous && "border-danger")}
              />
              <span className="text-[11.5px] leading-[14px] text-faint">календарных дней</span>
            </span>
            {errors.minContinuous ? (
              <span className="text-micro text-danger">{errors.minContinuous}</span>
            ) : null}
          </label>
        </div>

        <div className="w-px bg-line" />

        <div>
          <h3 className="text-[16px] leading-5 font-bold text-ink">Правила ЛНД</h3>
          <p className="mt-1 text-[10.5px] leading-[13px] text-muted">
            Диагностическое предупреждение без блокировки отправки заявки
          </p>

          <label className="mt-3 flex flex-col gap-1.5">
            <span className={LABEL}>Максимум заявок за год</span>
            <span className="flex items-center gap-3">
              <input
                type="text"
                inputMode="numeric"
                maxLength={2}
                value={draft.maxPeriods}
                disabled={disabled}
                aria-invalid={errors.maxPeriods ? true : undefined}
                onChange={(event) =>
                  onChange({ maxPeriods: event.target.value.replace(/\D/g, "").slice(0, 2) })
                }
                className={cn(NUMERIC_INPUT, errors.maxPeriods && "border-danger")}
              />
              <span className="text-[11.5px] leading-[14px] text-faint">заявок</span>
            </span>
            {errors.maxPeriods ? (
              <span className="text-micro text-danger">{errors.maxPeriods}</span>
            ) : null}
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
            value={selectedResponsibleId}
            disabled={disabled || adminOptions.length === 0}
            aria-invalid={errors.responsibleAccountId ? true : undefined}
            onChange={(event) => onChange({ responsibleAccountId: event.target.value })}
            className={cn(
              "h-11 w-full appearance-none rounded-control border border-line bg-surface pr-10 pl-[52px] text-[13px] font-medium text-ink focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:bg-surface-soft disabled:text-muted",
              errors.responsibleAccountId && "border-danger",
            )}
          >
            {adminOptions.length === 0 ? (
              <option value="">Загрузка администраторов...</option>
            ) : null}
            {adminOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.isInactive ? `${option.label} (неактивен)` : option.label}
              </option>
            ))}
          </select>
          <span className="pointer-events-none absolute top-1/2 left-2.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-pill bg-accent text-[10px] leading-[12px] font-bold text-ink">
            {selectedAdmin?.initials ?? "—"}
          </span>
          <ChevronDown
            aria-hidden
            size={16}
            strokeWidth={1.8}
            className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-muted"
          />
        </div>
        {errors.responsibleAccountId ? (
          <p className="mt-1.5 text-micro text-danger">{errors.responsibleAccountId}</p>
        ) : null}
      </div>

      <p className="mt-5 flex items-start gap-2 text-[10.5px] leading-[15px] text-muted">
        <Info aria-hidden size={16} strokeWidth={1.5} className="mt-px shrink-0 text-muted" />
        Коллизии по ролям вычисляются системой и блокируют согласование; правила минимальной части
        и числа заявок выводятся как диагностические предупреждения.
      </p>
    </section>
  );
}
