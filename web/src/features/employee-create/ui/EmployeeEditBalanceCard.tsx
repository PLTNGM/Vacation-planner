import { useId, useState, type FormEvent } from "react";

import { useToast } from "@/app/providers/useToast";
import {
  useAdjustVacationBalanceMutation,
  useVacationBalanceQuery,
} from "@/entities/vacation-balance";
import { isApiError } from "@/shared/api/errors";
import { formatDays, formatNumber } from "@/shared/lib/format";
import { Button, Input } from "@/shared/ui";

import { maskSignedIntegerInput } from "../model/number-mask";

type EmployeeEditBalanceCardProps = {
  employeeId: number;
  year: number;
};

const LABEL = "text-[11.5px] leading-[14px]";

type AdjustmentErrors = {
  delta?: string;
  comment?: string;
};

/** Правая карточка редактирования: текущий баланс из API (только чтение) и ручная корректировка. */
export function EmployeeEditBalanceCard({ employeeId, year }: EmployeeEditBalanceCardProps) {
  const { notify } = useToast();
  const balanceQuery = useVacationBalanceQuery(employeeId);
  const adjustMutation = useAdjustVacationBalanceMutation();
  const deltaInputId = useId();
  const commentInputId = useId();

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [delta, setDelta] = useState("");
  const [comment, setComment] = useState("");
  const [errors, setErrors] = useState<AdjustmentErrors>({});
  const [formError, setFormError] = useState<string>();

  const balance = balanceQuery.data;
  const isAdjusting = adjustMutation.isPending;

  const resetAdjustment = () => {
    setDelta("");
    setComment("");
    setErrors({});
    setFormError(undefined);
  };

  const handleAdjust = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isAdjusting) return;

    const nextErrors: AdjustmentErrors = {};
    const rawDelta = delta.trim();
    const deltaValue = rawDelta === "" ? Number.NaN : Number(rawDelta);
    if (rawDelta === "") {
      nextErrors.delta = "Укажите изменение в днях";
    } else if (!/^-?\d+$/.test(rawDelta)) {
      nextErrors.delta = "Введите целое число";
    } else if (deltaValue === 0) {
      nextErrors.delta = "Изменение не может быть равно 0";
    }

    const trimmedComment = comment.trim();
    if (!trimmedComment) {
      nextErrors.comment = "Укажите причину корректировки";
    } else if (trimmedComment.length > 500) {
      nextErrors.comment = "Не более 500 символов";
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setFormError(undefined);
    try {
      await adjustMutation.mutateAsync({
        employeeId,
        payload: {
          days_delta: deltaValue,
          comment: trimmedComment,
        },
      });
      notify({
        title: "Баланс отпусков скорректирован",
        description: `${deltaValue > 0 ? "+" : ""}${deltaValue} дн.`,
        tone: "success",
      });
      resetAdjustment();
      setAdjustOpen(false);
    } catch (error) {
      setFormError(
        isApiError(error)
          ? error.message
          : "Не удалось скорректировать баланс. Попробуйте ещё раз.",
      );
    }
  };

  return (
    <section className="rounded-card border border-line bg-surface px-5 pb-3 pt-4">
      <h2 className="text-[16px] font-bold leading-5 text-ink">Текущий баланс</h2>
      <p className="mt-0.5 text-[11.5px] leading-[14px] text-muted">
        Данные из системы · кампания {year}
      </p>

      {balanceQuery.isPending ? (
        <p className="mt-3 text-caption text-muted">Загрузка баланса…</p>
      ) : balanceQuery.isError ? (
        <div className="mt-3 flex flex-col items-start gap-2">
          <p role="alert" className="text-caption text-danger">
            {isApiError(balanceQuery.error)
              ? balanceQuery.error.message
              : "Не удалось загрузить баланс сотрудника"}
          </p>
          <Button
            variant="secondary"
            onClick={() => {
              void balanceQuery.refetch();
            }}
          >
            Повторить
          </Button>
        </div>
      ) : balance ? (
        <>
          <p className="mt-2 text-[34px] font-bold leading-[40px] tracking-[-0.02em] text-ink">
            {formatDays(balance.available_balance)}
          </p>
          <p className="mt-0.5 text-[10.5px] leading-[13px] text-muted">Доступно сейчас</p>

          <dl className="mt-2.5 flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-[12.5px] leading-[16px] text-ink-soft">Всего дней</dt>
              <dd className="text-[12.5px] font-semibold leading-[16px] text-ink">
                {formatNumber(balance.total_balance)}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-[12.5px] leading-[16px] text-ink-soft">Зарезервировано</dt>
              <dd className="text-[12.5px] font-semibold leading-[16px] text-ink">
                {formatNumber(balance.reserved_days)}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-[12.5px] leading-[16px] text-ink-soft">Использовано</dt>
              <dd className="text-[12.5px] font-semibold leading-[16px] text-ink">
                {formatNumber(balance.used_days)}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-[12.5px] leading-[16px] text-ink-soft">Годовая норма</dt>
              <dd className="text-[12.5px] font-semibold leading-[16px] text-ink">
                {formatNumber(balance.annual_vacation_days)}
              </dd>
            </div>
          </dl>

          {balance.accrued_years.length > 0 ? (
            <p className="mt-2 text-[10.5px] leading-[13px] text-muted">
              Начислены годы: {balance.accrued_years.join(", ")}
            </p>
          ) : null}

          <div className="mt-2.5 h-px bg-line" />

          <div className="mt-2.5 rounded-control bg-page p-3">
            <p className="text-[11.5px] font-semibold leading-[15px] text-ink">
              Изменение годовой нормы влияет только на будущие начисления
            </p>
            <p className="mt-0.5 text-[10.5px] leading-[13px] text-muted">
              Уже начисленные дни не пересчитываются. Для изменения текущего остатка используйте
              ручную корректировку.
            </p>
          </div>

          {!adjustOpen ? (
            <Button
              variant="secondary"
              className="mt-3 w-full"
              disabled={isAdjusting}
              onClick={() => {
                resetAdjustment();
                setAdjustOpen(true);
              }}
            >
              Скорректировать баланс
            </Button>
          ) : (
            <form
              noValidate
              className="mt-3 flex flex-col gap-2.5"
              onSubmit={(event) => {
                void handleAdjust(event);
              }}
            >
              <Input
                id={deltaInputId}
                label="Изменение баланса, дней"
                labelClassName={LABEL}
                inputMode="numeric"
                placeholder="Например, -2 или 3"
                maxLength={5}
                value={delta}
                disabled={isAdjusting}
                error={errors.delta}
                onChange={(event) => {
                  const next = maskSignedIntegerInput(event.target.value, 4);
                  setDelta(next);
                  setErrors((prev) => ({ ...prev, delta: undefined }));
                  setFormError(undefined);
                }}
              />
              <Input
                id={commentInputId}
                label="Причина корректировки"
                labelClassName={LABEL}
                placeholder="Например, перенос остатка прошлых лет"
                maxLength={500}
                value={comment}
                disabled={isAdjusting}
                error={errors.comment}
                onChange={(event) => {
                  setComment(event.target.value);
                  setErrors((prev) => ({ ...prev, comment: undefined }));
                  setFormError(undefined);
                }}
              />

              {formError ? (
                <p role="alert" className="text-caption text-danger">
                  {formError}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  variant="secondary"
                  disabled={isAdjusting}
                  onClick={() => {
                    resetAdjustment();
                    setAdjustOpen(false);
                  }}
                >
                  Отмена
                </Button>
                <Button type="submit" disabled={isAdjusting}>
                  {isAdjusting ? "Сохранение..." : "Применить корректировку"}
                </Button>
              </div>
            </form>
          )}
        </>
      ) : null}
    </section>
  );
}
