import { Check, Info } from "lucide-react";
import { useEffect, useRef, type FormEvent } from "react";

import { mockRolePalette } from "@/mocks/dictionaries";
import { cn } from "@/shared/lib/cn";
import { Button, Switch } from "@/shared/ui";

export type RoleFormValues = {
  id: string | null;
  name: string;
  colorKey: string;
  active: boolean;
};

type RoleFormCardProps = {
  values: RoleFormValues;
  /** Сколько групп уже используют роль (для редактирования). */
  usedGroups: number;
  error?: string;
  /** Меняется при нажатии «Добавить роль» — переводит фокус в поле названия. */
  focusKey?: number;
  onChange: (patch: Partial<RoleFormValues>) => void;
  onSubmit: () => void;
};

const LABEL = "text-[11.5px] leading-[14px] font-semibold text-muted";

/**
 * Правая панель A4 «Новая роль» / «Редактирование роли»: название, цвет для
 * диаграммы Ганта, предпросмотр полосы, статус (архив вместо удаления) и сохранение.
 */
export function RoleFormCard({
  values,
  usedGroups,
  error,
  focusKey,
  onChange,
  onSubmit,
}: RoleFormCardProps) {
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusKey) nameRef.current?.focus();
  }, [focusKey]);

  const color = mockRolePalette.find((item) => item.key === values.colorKey) ?? mockRolePalette[0];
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
        Название и цвет для диаграммы Ганта
      </p>

      <label className="mt-5 flex flex-col gap-1.5">
        <span className={LABEL}>Название</span>
        <input
          ref={nameRef}
          type="text"
          value={values.name}
          onChange={(event) => onChange({ name: event.target.value })}
          placeholder="Например, «Аналитик»"
          aria-invalid={error ? true : undefined}
          className={cn(
            "h-11 w-full rounded-control border bg-surface px-3.5 text-[13px] text-ink placeholder:text-faint focus:border-accent focus:outline-none",
            error ? "border-danger" : "border-line",
          )}
        />
        {error ? <span className="text-micro text-danger">{error}</span> : null}
      </label>

      <p className={cn(LABEL, "mt-4")}>Цвет для диаграммы</p>
      <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Цвет роли">
        {mockRolePalette.map((item) => {
          const selected = item.key === values.colorKey;
          return (
            <button
              key={item.key}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`${item.label} (${item.hex})`}
              onClick={() => onChange({ colorKey: item.key })}
              className={cn(
                "flex h-11 w-11 items-center justify-center rounded-control transition-shadow",
                item.swatchClass,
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
                  className={
                    item.key === "accent" || item.key === "accent-hover"
                      ? "text-ink"
                      : "text-onDark"
                  }
                />
              ) : null}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] leading-[14px] text-muted">
        {color.hex} · {color.label}
      </p>

      <p className="mt-4 text-[10.5px] leading-[13px] font-semibold text-muted">Предпросмотр</p>
      <div className="mt-2 h-16 rounded-control bg-surface-soft px-3 pt-2.5">
        <p className="truncate text-[11.5px] leading-[14px] font-semibold text-ink">
          {values.name.trim() || "Название роли"}
        </p>
        <div className="mt-2.5 flex items-center gap-2.5">
          <span aria-hidden className={cn("h-2 w-[90px] rounded-dot", color.barClass)} />
          <span aria-hidden className={cn("h-2 w-[60px] rounded-dot", color.barClass)} />
        </div>
      </div>

      <div className="mt-5 border-t border-line pt-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className={LABEL}>Статус роли</p>
            <p className="mt-1.5 text-[11.5px] leading-[14px] text-ink-soft">
              {values.active
                ? "Активна — доступна при назначении участников"
                : "Архив — не предлагается в новых назначениях"}
            </p>
          </div>
          <Switch
            checked={values.active}
            onCheckedChange={(checked) => onChange({ active: checked })}
            aria-label="Статус роли: активна"
          />
        </div>

        <p className="mt-4 flex items-start gap-2 text-[10.5px] leading-[13px] text-muted">
          <Info aria-hidden size={15} strokeWidth={1.5} className="mt-px shrink-0 text-muted" />
          {usedGroups > 0
            ? `Роль используется в ${usedGroups} группах. Удаление заменится архивированием.`
            : "Роль пока не используется в группах — её можно удалить без ограничений."}
        </p>
      </div>

      <div className="mt-4 border-t border-line pt-4 text-[10.5px] leading-[15px] text-faint">
        Архивная роль не предлагается в новых назначениях, но остаётся на старых графиках и в
        истории.
      </div>

      <div className="mt-auto pt-6">
        <Button type="submit" fullWidth>
          Сохранить роль
        </Button>
      </div>
    </form>
  );
}
