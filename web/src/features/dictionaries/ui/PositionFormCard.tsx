import { Info } from "lucide-react";
import { useEffect, useRef, type FormEvent } from "react";

import { cn } from "@/shared/lib/cn";
import { Button, Switch } from "@/shared/ui";

export type PositionFormValues = {
  id: number | null;
  name: string;
  active: boolean;
};

export type PositionFormFieldErrors = {
  name?: string;
};

type PositionFormCardProps = {
  values: PositionFormValues;
  usedEmployees: number;
  error?: string;
  fieldErrors?: PositionFormFieldErrors;
  isSubmitting?: boolean;
  /** Меняется при нажатии «Добавить должность» — фокус в поле названия. */
  focusKey?: number;
  onChange: (patch: Partial<PositionFormValues>) => void;
  onSubmit: () => void;
};

/** Правая панель A4.2 для создания и редактирования должности. */
export function PositionFormCard({
  values,
  usedEmployees,
  error,
  fieldErrors = {},
  isSubmitting = false,
  focusKey,
  onChange,
  onSubmit,
}: PositionFormCardProps) {
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusKey) nameRef.current?.focus();
  }, [focusKey]);

  const isEdit = values.id !== null;
  const nameError = fieldErrors.name ?? error;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit();
  };

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="scrollbar-subtle flex min-h-0 flex-col overflow-y-auto rounded-card border border-line bg-surface px-6 pt-5 pb-5"
    >
      <h2 className="text-[18px] leading-[22px] font-bold text-ink">
        {isEdit ? "Редактирование должности" : "Новая должность"}
      </h2>
      <p className="mt-1 text-[11.5px] leading-[14px] text-muted">
        Название должности в штатном расписании
      </p>

      <label className="mt-5 flex flex-col gap-1.5">
        <span className="text-[11.5px] leading-[14px] font-semibold text-muted">Название</span>
        <input
          ref={nameRef}
          type="text"
          value={values.name}
          onChange={(event) => onChange({ name: event.target.value })}
          placeholder="Например, «Ведущий аналитик»"
          aria-invalid={nameError ? true : undefined}
          className={cn(
            "h-11 w-full rounded-control border bg-surface px-3.5 text-[13px] text-ink placeholder:text-faint focus:border-accent focus:outline-none",
            nameError ? "border-danger" : "border-line",
          )}
        />
        {nameError ? <span className="text-micro text-danger">{nameError}</span> : null}
      </label>

      <div className="mt-6 border-t border-line pt-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11.5px] leading-[14px] font-semibold text-muted">Статус</p>
            <p className="mt-1.5 text-[11.5px] leading-[14px] text-ink-soft">
              {values.active
                ? "Активна — доступна в карточках сотрудников"
                : "Архив — не предлагается в новых карточках"}
            </p>
          </div>
          <Switch
            checked={values.active}
            onCheckedChange={(checked) => onChange({ active: checked })}
            aria-label="Статус должности: активна"
          />
        </div>

        <p className="mt-4 flex items-start gap-2 text-[10.5px] leading-[13px] text-muted">
          <Info aria-hidden size={15} strokeWidth={1.5} className="mt-px shrink-0 text-muted" />
          {usedEmployees > 0
            ? `Должность указана у ${usedEmployees} сотрудников. Удаление заменится архивированием.`
            : "Должность пока не используется — её можно удалить без ограничений."}
        </p>
      </div>

      <div className="mt-auto pt-6">
        <Button type="submit" fullWidth disabled={isSubmitting}>
          Сохранить должность
        </Button>
      </div>
    </form>
  );
}
