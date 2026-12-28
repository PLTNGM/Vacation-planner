import { CalendarDays, X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useToast } from "@/app/providers/useToast";
import { useCreateCalendarDayMutation, useUpdateCalendarDayMutation } from "@/entities/calendar";
import { applyFormApiError, isApiError, pickFieldErrors } from "@/shared/api/errors";
import type { CalendarDayResponse, CalendarDayType } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import { formatDateShort } from "@/shared/lib/date";
import { Button } from "@/shared/ui";

import {
  createExceptionMap,
  DAY_TYPE_ORDER,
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
type ModalFieldKey = (typeof FIELD_KEYS)[number] | "day_date";
type ModalFieldErrors = Partial<Record<ModalFieldKey, string>>;

type AddExceptionModalProps = {
  year: number;
  initialDate: string;
  days: readonly CalendarDayResponse[];
  onClose: () => void;
  onSaved: (date: string) => void;
};

function FieldLabel({ children }: { children: ReactNode }) {
  return (
    <span className="block text-[12.5px] font-semibold leading-[15px] text-ink">{children}</span>
  );
}

/** A7 · модалка «Новое исключение» (макет 5799). */
export function AddExceptionModal({
  year,
  initialDate,
  days,
  onClose,
  onSaved,
}: AddExceptionModalProps) {
  const { notify } = useToast();
  const createMutation = useCreateCalendarDayMutation();
  const updateMutation = useUpdateCalendarDayMutation();

  const exceptions = useMemo(() => createExceptionMap(days), [days]);
  const initialExisting = exceptions.get(initialDate) ?? null;

  const [dateText, setDateText] = useState(formatDateShort(initialDate));
  const [selectedType, setSelectedType] = useState<CalendarDayType>(
    initialExisting?.day_type ?? "holiday",
  );
  const [holidayTitle, setHolidayTitle] = useState(initialExisting?.title ?? "");
  const [transferredFrom, setTransferredFrom] = useState(
    initialExisting?.transferred_from ? formatDateShort(initialExisting.transferred_from) : "",
  );
  const [note, setNote] = useState(initialExisting?.note ?? "");
  const [fieldErrors, setFieldErrors] = useState<ModalFieldErrors>({});
  const [formError, setFormError] = useState<string>();

  const isPending = createMutation.isPending || updateMutation.isPending;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isPending) {
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isPending, onClose]);

  const parsedDate = parseDateInput(dateText);
  const validDate = parsedDate && parsedDate !== "" ? parsedDate : null;
  const effectiveYear = validDate ? Number(validDate.slice(0, 4)) : year;

  const clearError = (key: ModalFieldKey) => {
    setFieldErrors((current) => ({ ...current, [key]: undefined }));
    setFormError(undefined);
  };

  const chooseType = (type: CalendarDayType) => {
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

  const validate = (): ModalFieldErrors => {
    const errors: ModalFieldErrors = {};

    if (parsedDate === null) {
      errors.day_date = "Укажите дату в формате ДД.ММ.ГГГГ";
    } else if (parsedDate === "") {
      errors.day_date = "Укажите дату";
    } else {
      if (selectedType === "day_off" && isWeekendDate(parsedDate)) {
        errors.day_type = "Выходной запрещён для субботы и воскресенья";
      }
      if (selectedType === "working_day" && !isWeekendDate(parsedDate)) {
        errors.day_type = "Рабочий день запрещён для понедельника–пятницы";
      }
    }

    if (selectedType === "holiday" && !holidayTitle.trim()) {
      errors.title = "Укажите название праздника — оно обязательно для типа «Праздник»";
    } else if (holidayTitle.trim().length > 255) {
      errors.title = "Название праздника не должно превышать 255 символов";
    }

    if (transferredFrom.trim()) {
      const normalized = parseDateInput(transferredFrom);
      if (normalized === null) {
        errors.transferred_from = "Укажите дату в формате ДД.ММ.ГГГГ";
      } else if (normalized && normalized === parsedDate) {
        errors.transferred_from = "Дата переноса не может совпадать с выбранной датой";
      }
    }

    if (note.length > 255) {
      errors.note = "Комментарий не должен превышать 255 символов";
    }

    return errors;
  };

  const handleSave = async () => {
    const errors = validate();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setFormError(undefined);
      return;
    }
    if (!parsedDate) return;

    setFieldErrors({});
    setFormError(undefined);

    const payload = {
      day_type: selectedType,
      title: selectedType === "holiday" ? holidayTitle.trim() : null,
      transferred_from: parseDateInput(transferredFrom) || null,
      note: note.trim() ? note.trim() : null,
    };
    const existing = exceptions.get(parsedDate) ?? null;

    try {
      if (existing) {
        await updateMutation.mutateAsync({ dayDate: parsedDate, payload });
        notify({
          title: "Исключение обновлено",
          description: formatDateShort(parsedDate),
          tone: "success",
        });
      } else {
        await createMutation.mutateAsync({ day_date: parsedDate, ...payload });
        notify({
          title: "Исключение добавлено",
          description: formatDateShort(parsedDate),
          tone: "success",
        });
      }
      onSaved(parsedDate);
    } catch (caught) {
      if (isApiError(caught) && caught.status === 409) {
        setFormError(
          caught.message ||
            "Исключение на эту дату уже существует — измените дату или отредактируйте день в календаре",
        );
        return;
      }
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

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[color:var(--color-overlay)] p-3 sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Новое исключение"
        className="flex max-h-[calc(100vh-24px)] w-full max-w-[720px] flex-col overflow-hidden rounded-[16px] bg-surface sm:max-h-[calc(100vh-48px)] sm:rounded-[20px]"
      >
        <header className="relative shrink-0 px-4 pb-4 pr-12 pt-5 sm:px-8 sm:pb-[21px] sm:pt-[30px]">
          <h2 className="text-[20px] font-semibold leading-[24px] text-ink">Новое исключение</h2>
          <p className="mt-[6px] text-[12.5px] leading-[15px] text-muted">
            День-исключение · {effectiveYear} · источник manual
          </p>
          <button
            type="button"
            aria-label="Закрыть"
            disabled={isPending}
            onClick={onClose}
            className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-[8px] bg-surface-muted text-ink-soft transition-colors hover:bg-line-muted disabled:opacity-50 sm:right-8 sm:top-[26px]"
          >
            <X aria-hidden size={12} strokeWidth={2} />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto border-t border-line-soft px-4 pt-4 sm:px-8 sm:pt-5">
          <div className="pb-6">
            <FieldLabel>Дата</FieldLabel>
            <div className="relative mt-[9px]">
              <input
                id="add-exception-date"
                type="text"
                inputMode="numeric"
                aria-label="Дата"
                placeholder="ДД.ММ.ГГГГ"
                maxLength={10}
                value={dateText}
                disabled={isPending}
                onChange={(event) => {
                  setDateText((current) => maskDateInput(event.target.value, current));
                  clearError("day_date");
                }}
                className={cn(
                  "h-12 w-full rounded-[12px] border bg-surface pl-4 pr-11 text-[13px] font-medium leading-[17px] text-ink placeholder:text-faint focus:border-accent focus:outline-none",
                  fieldErrors.day_date ? "border-danger" : "border-line",
                )}
              />
              <CalendarDays
                aria-hidden
                size={16}
                strokeWidth={1.5}
                className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted"
              />
            </div>
            {fieldErrors.day_date ? (
              <p role="alert" className="mt-1.5 text-[11px] leading-[14px] text-danger">
                {fieldErrors.day_date}
              </p>
            ) : null}

            <div className="mt-5">
              <FieldLabel>Тип дня</FieldLabel>
              <div className="mt-[9px] grid grid-cols-2 gap-2 sm:grid-cols-[154fr_154fr_170fr_142fr] sm:gap-3">
                {DAY_TYPE_ORDER.map((type) => {
                  const active = selectedType === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      aria-pressed={active}
                      disabled={isPending}
                      onClick={() => chooseType(type)}
                      className={cn(
                        "h-11 rounded-[12px] text-[12.5px] font-semibold leading-[16px] transition-colors disabled:opacity-60",
                        active
                          ? "bg-ink text-onDark"
                          : "border border-line bg-surface text-ink-soft hover:bg-surface-soft",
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
            </div>

            <div className="mt-5">
              <div className="flex items-baseline justify-between gap-3">
                <label
                  htmlFor="add-exception-holiday"
                  className="block text-[12.5px] font-semibold leading-[15px] text-ink"
                >
                  Праздник
                </label>
                <span className="text-[11px] leading-[14px] text-faint">
                  обязателен для типа «Праздник»
                </span>
              </div>
              <input
                id="add-exception-holiday"
                type="text"
                maxLength={255}
                aria-label="Праздник"
                value={holidayTitle}
                disabled={isPending || selectedType !== "holiday"}
                placeholder={
                  selectedType === "holiday"
                    ? "Например, День Победы"
                    : "Доступно для типа «Праздник»"
                }
                onChange={(event) => {
                  setHolidayTitle(event.target.value);
                  clearError("title");
                }}
                className={cn(
                  "mt-[9px] h-12 w-full rounded-[12px] border bg-surface px-4 text-[13px] font-medium leading-[17px] text-ink placeholder:text-faint focus:border-accent focus:outline-none disabled:bg-surface-soft disabled:text-muted",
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
              <FieldLabel>Дата переноса</FieldLabel>
              <div className="relative mt-[9px]">
                <input
                  id="add-exception-transferred-from"
                  type="text"
                  inputMode="numeric"
                  aria-label="Дата переноса"
                  placeholder="Не требуется"
                  maxLength={10}
                  value={transferredFrom}
                  disabled={isPending}
                  onChange={(event) => {
                    setTransferredFrom((current) => maskDateInput(event.target.value, current));
                    clearError("transferred_from");
                  }}
                  className={cn(
                    "h-12 w-full rounded-[12px] border bg-surface pl-4 pr-11 text-[13px] font-medium leading-[17px] text-ink placeholder:text-faint focus:border-accent focus:outline-none",
                    fieldErrors.transferred_from ? "border-danger" : "border-line",
                  )}
                />
                <CalendarDays
                  aria-hidden
                  size={16}
                  strokeWidth={1.5}
                  className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted"
                />
              </div>
              {fieldErrors.transferred_from ? (
                <p role="alert" className="mt-1.5 text-[11px] leading-[14px] text-danger">
                  {fieldErrors.transferred_from}
                </p>
              ) : null}
            </div>

            <div className="mt-4">
              <FieldLabel>Комментарий</FieldLabel>
              <div className="relative mt-[9px]">
                <textarea
                  id="add-exception-comment"
                  aria-label="Комментарий"
                  value={note}
                  maxLength={255}
                  disabled={isPending}
                  placeholder="Региональный праздник"
                  onChange={(event) => {
                    setNote(event.target.value);
                    clearError("note");
                  }}
                  className={cn(
                    "h-[72px] w-full resize-none rounded-[12px] border bg-surface px-4 pb-7 pt-3 text-[13px] font-medium leading-[17px] text-ink placeholder:text-faint focus:border-accent focus:outline-none disabled:bg-surface-soft",
                    fieldErrors.note ? "border-danger" : "border-line",
                  )}
                />
                <span className="pointer-events-none absolute bottom-[13px] right-4 text-[10.5px] font-medium leading-[13px] text-faint">
                  {note.length} / 255
                </span>
              </div>
              {fieldErrors.note ? (
                <p role="alert" className="mt-1.5 text-[11px] leading-[14px] text-danger">
                  {fieldErrors.note}
                </p>
              ) : null}
            </div>

            {formError ? (
              <div
                role="alert"
                className="mt-4 rounded-[10px] border border-danger-border bg-danger-soft px-3 py-2 text-[11px] leading-[15px] text-danger"
              >
                {formError}
              </div>
            ) : null}
          </div>
        </div>

        <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-line-soft px-4 pb-5 pt-4 sm:gap-5 sm:px-8 sm:pb-8 sm:pt-[23px]">
          <Button
            variant="secondary"
            disabled={isPending}
            onClick={onClose}
            className="h-11 min-w-0 flex-1 text-[13px] font-semibold sm:w-[150px] sm:flex-none"
          >
            Отмена
          </Button>
          <Button
            disabled={isPending}
            onClick={() => {
              void handleSave();
            }}
            className="h-11 min-w-0 flex-1 text-[13px] font-bold sm:w-[142px] sm:flex-none"
          >
            {isPending ? "Сохранение…" : "Сохранить"}
          </Button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
