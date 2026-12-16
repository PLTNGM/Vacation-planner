import { Check } from "lucide-react";
import { useEffect, useRef, type FormEvent } from "react";

import { findRoleColorOption, ROLE_COLOR_PALETTE } from "@/entities/role";
import { cn } from "@/shared/lib/cn";
import { Button } from "@/shared/ui";

export type RoleFormValues = {
  id: number | null;
  name: string;
  description: string;
  color: string;
};

export type RoleFormFieldErrors = {
  name?: string;
  description?: string;
  color?: string;
};

type RoleFormCardProps = {
  values: RoleFormValues;
  error?: string;
  fieldErrors?: RoleFormFieldErrors;
  isSubmitting?: boolean;
  /** Меняется при нажатии «Добавить роль» — переводит фокус в поле названия. */
  focusKey?: number;
  onChange: (patch: Partial<RoleFormValues>) => void;
  onCancelEdit?: () => void;
  onSubmit: () => void;
};

const LABEL = "text-[11.5px] leading-[14px] font-semibold text-muted";

/**
 * Правая панель A4 «Новая роль» / «Редактирование роли»: название, описание,
 * цвет для диаграммы Ганта, предпросмотр полосы и сохранение.
 */
export function RoleFormCard({
  values,
  error,
  fieldErrors,
  isSubmitting = false,
  focusKey,
  onChange,
  onCancelEdit,
  onSubmit,
}: RoleFormCardProps) {
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusKey) nameRef.current?.focus();
  }, [focusKey]);

  const normalizedColor = values.color.trim().toUpperCase();
  const paletteMatch = findRoleColorOption(normalizedColor);
  const isEdit = values.id !== null;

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
        {isEdit ? "Редактирование роли" : "Новая роль"}
      </h2>
      <p className="mt-1 text-[11.5px] leading-[14px] text-muted">
        Название, описание и цвет для диаграммы Ганта
      </p>

      <label className="mt-5 flex flex-col gap-1.5">
        <span className={LABEL}>Название</span>
        <input
          ref={nameRef}
          type="text"
          value={values.name}
          onChange={(event) => onChange({ name: event.target.value })}
          placeholder="Например, «Аналитик»"
          aria-invalid={fieldErrors?.name ? true : undefined}
          className={cn(
            "h-11 w-full rounded-control border bg-surface px-3.5 text-[13px] text-ink placeholder:text-faint focus:border-accent focus:outline-none",
            fieldErrors?.name ? "border-danger" : "border-line",
          )}
        />
        {fieldErrors?.name ? (
          <span className="text-micro text-danger">{fieldErrors.name}</span>
        ) : null}
      </label>

      <label className="mt-4 flex flex-col gap-1.5">
        <span className={LABEL}>Описание</span>
        <input
          type="text"
          value={values.description}
          onChange={(event) => onChange({ description: event.target.value })}
          placeholder="Необязательно, до 255 символов"
          maxLength={255}
          aria-invalid={fieldErrors?.description ? true : undefined}
          className={cn(
            "h-11 w-full rounded-control border bg-surface px-3.5 text-[13px] text-ink placeholder:text-faint focus:border-accent focus:outline-none",
            fieldErrors?.description ? "border-danger" : "border-line",
          )}
        />
        {fieldErrors?.description ? (
          <span className="text-micro text-danger">{fieldErrors.description}</span>
        ) : null}
      </label>

      <p className={cn(LABEL, "mt-4")}>Цвет для диаграммы</p>
      <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Цвет роли">
        {ROLE_COLOR_PALETTE.map((item) => {
          const selected = item.hex === normalizedColor;
          return (
            <button
              key={item.hex}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`${item.label} (${item.hex})`}
              onClick={() => onChange({ color: item.hex })}
              style={{ backgroundColor: item.hex }}
              className={cn(
                "flex h-11 w-11 items-center justify-center rounded-control transition-shadow",
                selected
                  ? "border-2 border-ink shadow-[inset_0_0_0_1px] shadow-surface"
                  : "border border-line-soft hover:opacity-90",
              )}
            >
              {selected ? (
                <Check
                  aria-hidden
                  size={16}
                  strokeWidth={2.4}
                  className={item.lightSwatch ? "text-ink" : "text-onDark"}
                />
              ) : null}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] leading-[14px] text-muted">
        {normalizedColor}
        {paletteMatch ? ` · ${paletteMatch.label}` : ""}
      </p>
      {fieldErrors?.color ? (
        <span className="mt-1 text-micro text-danger">{fieldErrors.color}</span>
      ) : null}

      <p className="mt-4 text-[10.5px] leading-[13px] font-semibold text-muted">Предпросмотр</p>
      <div className="mt-2 h-16 rounded-control bg-surface-soft px-3 pt-2.5">
        <p className="truncate text-[11.5px] leading-[14px] font-semibold text-ink">
          {values.name.trim() || "Название роли"}
        </p>
        <div className="mt-2.5 flex items-center gap-2.5">
          <span
            aria-hidden
            className="h-2 w-[90px] rounded-dot"
            style={{ backgroundColor: normalizedColor }}
          />
          <span
            aria-hidden
            className="h-2 w-[60px] rounded-dot"
            style={{ backgroundColor: normalizedColor }}
          />
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-control border border-danger/30 bg-danger/5 px-3 py-2 text-caption text-danger"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-auto flex flex-col gap-2 pt-6">
        <Button type="submit" fullWidth disabled={isSubmitting}>
          {isSubmitting ? "Сохранение..." : "Сохранить роль"}
        </Button>
        {isEdit && onCancelEdit ? (
          <Button type="button" variant="secondary" fullWidth onClick={onCancelEdit} disabled={isSubmitting}>
            Отмена
          </Button>
        ) : null}
      </div>
    </form>
  );
}
