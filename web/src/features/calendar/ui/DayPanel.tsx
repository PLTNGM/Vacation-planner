import { CalendarDays, X } from "lucide-react";
import { useMemo, useState } from "react";

import { useToast } from "@/app/providers/useToast";
import {
  useCreateCalendarDayMutation,
  useDeleteCalendarDayMutation,
  useUpdateCalendarDayMutation,
} from "@/entities/calendar";
import { applyFormApiError, isApiError, pickFieldErrors } from "@/shared/api/errors";
import type { CalendarDayResponse, CalendarDayType } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import { formatDateRu, formatDateShort } from "@/shared/lib/date";
import { Button, ConfirmModal, Input } from "@/shared/ui";

import {
  createExceptionMap,
  DAY_TYPE_ORDER,
  formatDaySubtitle,
  formatFullDate,
  getCellLabel,
  getEffectiveDayType,
  isWeekendDate,
  maskDateInput,
  parseDateInput,
} from "../model/calendarDays";

const PANEL_TYPE_LABELS: Record<CalendarDayType, string> = {
  holiday: "Праздник",
  day_off: "Выходной",
  shortened: "Сокращённый",
  working_day: "Рабочий",
};

const FIELD_KEYS = ["day_type", "title", "transferred_from", "note"] as const;
type DayFieldKey = (typeof FIELD_KEYS)[number];
type DayFieldErrors = Partial<Record<DayFieldKey, string>>;

type DayPanelProps = {
  date: string;
  days: readonly CalendarDayResponse[];
  canEdit: boolean;
};

/** A7 · панель выбранного дня: тип, праздник, перенос, комментарий, источник. */
export function DayPanel({ date, days, canEdit }: DayPanelProps) {
  const { notify } = useToast();
  const exceptions = useMemo(() => createExceptionMap(days), [days]);
  const existing = exceptions.get(date) ?? null;
  const effectiveType = getEffectiveDayType(date, existing);

  const [selectedType, setSelectedType] = useState<CalendarDayType | "">(existing?.day_type ?? "");
  const [holidayTitle, setHolidayTitle] = useState(existing?.title ?? "");
  const [transferredFrom, setTransferredFrom] = useState(
    existing?.transferred_from ? formatDateShort(existing.transferred_from) : "",
  );
  const [note, setNote] = useState(existing?.note ?? "");
  const [fieldErrors, setFieldErrors] = useState<DayFieldErrors>({});
  const [formError, setFormError] = useState<string>();
  const [deleteOpen, setDeleteOpen] = useState(false);

  const createMutation = useCreateCalendarDayMutation();
  const updateMutation = useUpdateCalendarDayMutation();
  const deleteMutation = useDeleteCalendarDayMutation();

  const isPending =
    createMutation.isPending || updateMutation.isPending || deleteMutation.isPending;

  const resetForm = () => {
    setSelectedType("");
    setHolidayTitle("");
    setTransferredFrom("");
    setNote("");
    setFieldErrors({});
    setFormError(undefined);
  };

  const chooseType = (type: CalendarDayType) => {
    if (!canEdit) return;
    setSelectedType(type);
    if (type !== "holiday") {
      setHolidayTitle("");
    }
    setFieldErrors((current) => ({
      ...current,
      day_type: undefined,
      title: type === "holiday" ? current.title : undefined,
    }));
    setFormError(undefined);
  };

  const validate = (): DayFieldErrors => {
    const errors: DayFieldErrors = {};

    if (!selectedType) {
      errors.day_type = "Выберите тип дня";
    } else {
      if (selectedType === "day_off" && isWeekendDate(date)) {
        errors.day_type = "Выходной запрещён для субботы и воскресенья";
      }
      if (selectedType === "working_day" && !isWeekendDate(date)) {
        errors.day_type = "Рабочий день запрещён для понедельника–пятницы";
      }
      if (selectedType === "holiday" && !holidayTitle.trim()) {
        errors.title = "Укажите название праздника — оно обязательно для типа «Праздник»";
      } else if (holidayTitle.trim().length > 255) {
        errors.title = "Название праздника не должно превышать 255 символов";
      }
    }

    if (transferredFrom.trim()) {
      const normalized = parseDateInput(transferredFrom);
      if (normalized === null) {
        errors.transferred_from = "Укажите дату в формате ДД.ММ.ГГГГ";
      } else if (normalized === date) {
        errors.transferred_from = "Дата переноса не может совпадать с выбранным днём";
      }
    }

    if (note.length > 255) {
      errors.note = "Комментарий не должен превышать 255 символов";
    }

    return errors;
  };

  const handleSave = async () => {
    if (!canEdit) return;
    const errors = validate();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setFormError(undefined);
      return;
    }
    if (!selectedType) return;

    setFieldErrors({});
    setFormError(undefined);

    const payload = {
      day_type: selectedType,
      title: selectedType === "holiday" ? holidayTitle.trim() : null,
      transferred_from: parseDateInput(transferredFrom) || null,
      note: note.trim() ? note.trim() : null,
    };

    try {
      if (existing) {
        await updateMutation.mutateAsync({
          dayDate: date,
          payload,
        });
        notify({
          title: "Исключение обновлено",
          description: formatDateRu(date),
          tone: "success",
        });
      } else {
        await createMutation.mutateAsync({
          day_date: date,
          ...payload,
        });
        notify({
          title: "Исключение добавлено",
          description: formatDateRu(date),
          tone: "success",
        });
      }
    } catch (caught) {
      applyFormApiError(caught, {
        fallbackMessage: "Не удалось сохранить исключение",
        onFieldErrors: (serverFields) => {
          const { mapped, hasAny } = pickFieldErrors(serverFields, FIELD_KEYS);
          setFieldErrors(mapped);
          return hasAny;
        },
        onFormError: setFormError,
      });
    }
  };

  const handleDelete = async () => {
    if (!existing) return;
    try {
      await deleteMutation.mutateAsync(date);
      setDeleteOpen(false);
      resetForm();
      notify({
        title: "Исключение удалено",
        description: `${formatDateRu(date)} — день возвращён к базовой пятидневке`,
        tone: "success",
      });
    } catch (caught) {
      setDeleteOpen(false);
      if (isApiError(caught) && caught.status === 404) {
        resetForm();
        notify({
          title: "Исключение уже удалено",
          description: caught.message,
          tone: "info",
        });
        return;
      }
      notify({
        title: "Не удалось удалить исключение",
        description: isApiError(caught) ? caught.message : "Попробуйте повторить позже",
        tone: "error",
      });
    }
  };

  const typeChipClass =
    effectiveType === "holiday"
      ? "border border-accent-border bg-accent-soft text-ink"
      : effectiveType === "day_off" || effectiveType === "shortened"
        ? "border border-transparent bg-surface-muted text-ink-soft"
        : "border border-line bg-surface text-ink-soft";

  const sourceNote = existing
    ? existing.source === "manual"
      ? "Ручное изменение, сохранится при импорте"
      : "Загружено из XML-файла"
    : "Базовое правило пятидневки";

  return (
    <>
      <section
        aria-label={`День ${formatDateRu(date)}`}
        className="flex w-full flex-col overflow-hidden rounded-card border border-line bg-surface px-4 pt-4 xl:h-full xl:min-h-0 xl:max-w-[506px] xl:px-6 xl:pt-5"
      >
        <div className="pb-4 xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
          <h2 className="text-[18px] font-bold leading-[22px] text-ink">{formatFullDate(date)}</h2>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-[11.5px] leading-[14px] text-muted">
              {formatDaySubtitle(date)}
            </span>
            <span
              className={cn(
                "inline-flex h-6 min-w-[96px] items-center justify-center rounded-[12px] px-3 text-[10.5px] font-semibold leading-[14px]",
                typeChipClass,
              )}
            >
              {getCellLabel(effectiveType)}
            </span>
            {existing ? (
              <span className="inline-flex h-6 w-[88px] items-center justify-center rounded-[12px] bg-surface-muted text-[10.5px] font-medium leading-[14px] text-muted">
                {existing.source}
              </span>
            ) : null}
          </div>

          <p className="mt-4 text-[11.5px] font-semibold leading-[14px] text-muted">Тип дня</p>

          <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-2">
            {DAY_TYPE_ORDER.map((type) => {
              const active = selectedType === type;
              return (
                <button
                  key={type}
                  type="button"
                  aria-pressed={active}
                  disabled={!canEdit}
                  onClick={() => chooseType(type)}
                  className={cn(
                    "h-9 rounded-[10px] text-[11.5px] leading-[15px] transition-colors disabled:cursor-default",
                    active
                      ? "bg-ink font-semibold text-onDark"
                      : "border border-line bg-surface font-medium text-ink-soft hover:bg-surface-soft disabled:opacity-60",
                  )}
                >
                  {PANEL_TYPE_LABELS[type]}
                </button>
              );
            })}
          </div>

          {fieldErrors.day_type ? (
            <p role="alert" className="mt-1.5 text-[11px] leading-[14px] text-danger">
              {fieldErrors.day_type}
            </p>
          ) : null}

          <div className="mt-[18px] border-t border-line" />

          <div className="mt-5">
            <label
              htmlFor="calendar-day-holiday"
              className="block text-[11.5px] font-semibold leading-[14px] text-muted"
            >
              Праздник
              {selectedType === "holiday" ? <span className="text-accent-deep"> *</span> : null}
            </label>
            <input
              id="calendar-day-holiday"
              type="text"
              maxLength={255}
              value={holidayTitle}
              disabled={!canEdit || selectedType !== "holiday"}
              placeholder={
                selectedType === "holiday"
                  ? "Например, День Победы"
                  : "Доступно для типа «Праздник»"
              }
              onChange={(event) => {
                setHolidayTitle(event.target.value);
                setFieldErrors((current) => ({ ...current, title: undefined }));
                setFormError(undefined);
              }}
              className={cn(
                "mt-1.5 h-11 w-full rounded-control border bg-surface px-3.5 text-[13px] text-ink transition-colors placeholder:text-faint focus:border-accent focus:outline-none disabled:bg-surface-soft disabled:text-muted",
                fieldErrors.title ? "border-danger" : "border-line",
              )}
            />
            {fieldErrors.title ? (
              <p role="alert" className="mt-1.5 text-[11px] leading-[14px] text-danger">
                {fieldErrors.title}
              </p>
            ) : null}
          </div>

          <div className="mt-4">
            <Input
              id="calendar-day-transferred-from"
              label="Дата переноса"
              labelClassName="text-[11.5px] leading-[14px] font-semibold text-muted"
              type="text"
              placeholder="ДД.ММ.ГГГГ"
              maxLength={10}
              value={transferredFrom}
              disabled={!canEdit}
              error={fieldErrors.transferred_from}
              icon={<CalendarDays aria-hidden size={16} strokeWidth={1.5} />}
              onChange={(event) => {
                setTransferredFrom((current) => maskDateInput(event.target.value, current));
                setFieldErrors((current) => ({ ...current, transferred_from: undefined }));
                setFormError(undefined);
              }}
              className="text-[13px]"
            />
          </div>

          <div className="mt-4">
            <label
              htmlFor="calendar-day-comment"
              className="block text-[11.5px] font-semibold leading-[14px] text-muted"
            >
              Комментарий
            </label>
            <div className="relative mt-1.5">
              <textarea
                id="calendar-day-comment"
                value={note}
                maxLength={255}
                disabled={!canEdit}
                placeholder="Перенос выходного дня с 31.12.2026"
                onChange={(event) => {
                  setNote(event.target.value);
                  setFieldErrors((current) => ({ ...current, note: undefined }));
                  setFormError(undefined);
                }}
                className={cn(
                  "h-[104px] w-full resize-none rounded-[10px] border bg-surface px-3.5 py-3 text-[12px] leading-[16px] text-ink placeholder:text-faint focus:border-accent focus:outline-none disabled:bg-surface-soft disabled:text-muted",
                  fieldErrors.note ? "border-danger" : "border-line",
                )}
              />
              <span className="pointer-events-none absolute bottom-3 right-3.5 text-[9.5px] leading-[11px] text-faint">
                {note.length} / 255
              </span>
            </div>
            {fieldErrors.note ? (
              <p role="alert" className="mt-1.5 text-[11px] leading-[14px] text-danger">
                {fieldErrors.note}
              </p>
            ) : null}
          </div>

          <div className="mt-4 flex items-center gap-2.5">
            <span className="text-[11.5px] font-semibold leading-[14px] text-muted">Источник</span>
            {existing ? (
              <span className="inline-flex h-[22px] w-[88px] shrink-0 items-center justify-center rounded-[11px] bg-surface-muted text-[10px] font-medium leading-[13px] text-muted">
                {existing.source}
              </span>
            ) : null}
            <span className="min-w-0 text-[10px] leading-[12px] text-faint">{sourceNote}</span>
          </div>
        </div>

        <div className="shrink-0 border-t border-line pb-4 pt-4">
          {formError ? (
            <div
              role="alert"
              className="mb-3 rounded-[10px] border border-danger-border bg-danger-soft px-3 py-2 text-[11px] leading-[15px] text-danger"
            >
              {formError}
            </div>
          ) : null}

          {canEdit ? (
            <>
              <Button
                fullWidth
                onClick={() => {
                  void handleSave();
                }}
                disabled={isPending}
                className="h-11 text-[13px]"
              >
                {isPending ? "Сохранение…" : "Сохранить"}
              </Button>

              {existing ? (
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => setDeleteOpen(true)}
                  className="mt-3 inline-flex h-7 w-full items-center justify-center gap-2 rounded-[10px] text-[11.5px] font-medium leading-[14px] text-muted transition-colors hover:bg-surface-soft hover:text-ink disabled:opacity-50"
                >
                  <X aria-hidden size={13} strokeWidth={1.8} />
                  Удалить исключение
                </button>
              ) : null}
            </>
          ) : (
            <p className="rounded-[10px] border border-line bg-surface-soft px-3 py-2.5 text-[11px] leading-[15px] text-muted">
              Только просмотр: редактирование календаря доступно администратору.
            </p>
          )}
        </div>
      </section>

      <ConfirmModal
        open={deleteOpen}
        title="Удалить исключение?"
        description={`День ${formatDateRu(date)} вернётся к базовой пятидневке (Пн–Пт рабочие, Сб–Вс выходные).`}
        confirmLabel="Удалить"
        isLoading={deleteMutation.isPending}
        onConfirm={() => {
          void handleDelete();
        }}
        onCancel={() => setDeleteOpen(false)}
      />
    </>
  );
}
