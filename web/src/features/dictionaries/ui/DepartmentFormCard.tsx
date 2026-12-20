import { Info } from "lucide-react";
import { useEffect, useRef, type FormEvent } from "react";

import type { DepartmentResponse } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import { Button, Switch } from "@/shared/ui";

export type DepartmentFormValues = {
  id: number | null;
  name: string;
  parentId: string;
  active: boolean;
};

export type DepartmentFormFieldErrors = {
  name?: string;
  parent_id?: string;
};

type DepartmentFormCardProps = {
  values: DepartmentFormValues;
  departments: DepartmentResponse[];
  usedEmployees: number;
  error?: string;
  fieldErrors?: DepartmentFormFieldErrors;
  isSubmitting?: boolean;
  /** Меняется при нажатии «Добавить подразделение» — фокус в поле названия. */
  focusKey?: number;
  onChange: (patch: Partial<DepartmentFormValues>) => void;
  onSubmit: () => void;
};

/** Правая панель A4.2 для создания и редактирования подразделения. */
export function DepartmentFormCard({
  values,
  departments,
  usedEmployees,
  error,
  fieldErrors = {},
  isSubmitting = false,
  focusKey,
  onChange,
  onSubmit,
}: DepartmentFormCardProps) {
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusKey) nameRef.current?.focus();
  }, [focusKey]);

  const isEdit = values.id !== null;
  const parentOptions = departments.filter(
    (item) =>
      item.id !== values.id &&
      (item.is_active || (values.parentId !== "" && String(item.id) === values.parentId)),
  );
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
        {isEdit ? "Редактирование подразделения" : "Новое подразделение"}
      </h2>
      <p className="mt-1 text-[11.5px] leading-[14px] text-muted">
        Название и родительское подразделение
      </p>

      <label className="mt-5 flex flex-col gap-1.5">
        <span className="text-[11.5px] leading-[14px] font-semibold text-muted">Название</span>
        <input
          ref={nameRef}
          type="text"
          value={values.name}
          onChange={(event) => onChange({ name: event.target.value })}
          placeholder="Например, «Финансы»"
          aria-invalid={nameError ? true : undefined}
          className={cn(
            "h-11 w-full rounded-control border bg-surface px-3.5 text-[13px] text-ink placeholder:text-faint focus:border-accent focus:outline-none",
            nameError ? "border-danger" : "border-line",
          )}
        />
        {nameError ? <span className="text-micro text-danger">{nameError}</span> : null}
      </label>

      <label className="mt-4 flex flex-col gap-1.5">
        <span className="text-[11.5px] leading-[14px] font-semibold text-muted">
          Родительское подразделение
        </span>
        <select
          value={values.parentId}
          onChange={(event) => onChange({ parentId: event.target.value })}
          aria-invalid={fieldErrors.parent_id ? true : undefined}
          className={cn(
            "h-11 w-full rounded-control border bg-surface px-3.5 text-[13px] text-ink focus:border-accent focus:outline-none",
            fieldErrors.parent_id ? "border-danger" : "border-line",
          )}
        >
          <option value="">Нет — верхний уровень</option>
          {parentOptions.map((item) => (
            <option key={item.id} value={String(item.id)}>
              {item.name}
            </option>
          ))}
        </select>
        {fieldErrors.parent_id ? (
          <span className="text-micro text-danger">{fieldErrors.parent_id}</span>
        ) : null}
      </label>

      <div className="mt-6 border-t border-line pt-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11.5px] leading-[14px] font-semibold text-muted">Статус</p>
            <p className="mt-1.5 text-[11.5px] leading-[14px] text-ink-soft">
              {values.active
                ? "Активно — доступно в карточках сотрудников"
                : "Архив — не предлагается в новых карточках"}
            </p>
          </div>
          <Switch
            checked={values.active}
            onCheckedChange={(checked) => onChange({ active: checked })}
            aria-label="Статус подразделения: активно"
          />
        </div>

        <p className="mt-4 flex items-start gap-2 text-[10.5px] leading-[13px] text-muted">
          <Info aria-hidden size={15} strokeWidth={1.5} className="mt-px shrink-0 text-muted" />
          {usedEmployees > 0
            ? `Подразделение указано у ${usedEmployees} сотрудников. Удаление заменится архивированием.`
            : "Подразделение пока не используется — его можно удалить без ограничений."}
        </p>
      </div>

      <div className="mt-auto pt-6">
        <Button type="submit" fullWidth disabled={isSubmitting}>
          Сохранить подразделение
        </Button>
      </div>
    </form>
  );
}
