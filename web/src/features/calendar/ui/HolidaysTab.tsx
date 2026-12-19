import { Info, Search } from "lucide-react";
import { useMemo, useState } from "react";

import { useToast } from "@/app/providers/useToast";
import {
  useCreateHolidayMutation,
  useDeleteHolidayMutation,
  useHolidaysQuery,
  useUpdateHolidayMutation,
} from "@/entities/calendar";
import { applyFormApiError, isApiError } from "@/shared/api/errors";
import type { CalendarDayResponse, CalendarHolidayBriefResponse } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import { formatDateShort } from "@/shared/lib/date";
import { pluralize } from "@/shared/lib/format";
import { Button, ConfirmModal, Input, Skeleton } from "@/shared/ui";

export type HolidayPanelMode = { kind: "create" } | { kind: "edit"; id: number } | null;

type HolidaysTabProps = {
  year: number;
  days: readonly CalendarDayResponse[];
  canEdit: boolean;
  mode: HolidayPanelMode;
  onModeChange: (mode: HolidayPanelMode) => void;
};

function holidaysWord(count: number): string {
  return pluralize(count, ["праздник", "праздника", "праздников"]);
}

function daysWord(count: number): string {
  return pluralize(count, ["день", "дня", "дней"]);
}

function formatIsoDate(iso: string | undefined): string {
  if (!iso) return "—";
  return formatDateShort(iso.slice(0, 10));
}

type HolidayStatusChipProps = {
  used: boolean;
};

function HolidayStatusChip({ used }: HolidayStatusChipProps) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center justify-center rounded-[12px] text-[10px] leading-[12px] font-medium",
        used ? "w-[96px] bg-ink text-onDark" : "w-[104px] bg-surface-muted text-muted",
      )}
    >
      {used ? "Используется" : "Не используется"}
    </span>
  );
}

type CreateHolidayPanelProps = {
  canEdit: boolean;
  onCreated: () => void;
  onCancel: () => void;
};

function CreateHolidayPanel({ canEdit, onCreated, onCancel }: CreateHolidayPanelProps) {
  const { notify } = useToast();
  const createMutation = useCreateHolidayMutation();
  const [title, setTitle] = useState("");
  const [fieldError, setFieldError] = useState<string>();
  const [formError, setFormError] = useState<string>();

  const submit = async () => {
    if (!canEdit) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setFieldError("Укажите название праздника");
      setFormError(undefined);
      return;
    }
    if (trimmed.length > 255) {
      setFieldError("Название не должно превышать 255 символов");
      setFormError(undefined);
      return;
    }

    setFieldError(undefined);
    setFormError(undefined);

    try {
      await createMutation.mutateAsync({ title: trimmed });
      notify({ title: "Праздник добавлен", description: trimmed, tone: "success" });
      onCreated();
    } catch (error) {
      if (isApiError(error) && error.status === 409) {
        setFormError(error.message || "Праздник с таким названием уже есть");
        return;
      }
      applyFormApiError(error, {
        fallbackMessage: "Не удалось сохранить праздник",
        onFieldErrors: (serverFields) => {
          const message = serverFields.title;
          if (message) {
            setFieldError(message);
            return true;
          }
          return false;
        },
        onFormError: setFormError,
      });
    }
  };

  return (
    <section
      aria-label="Новый праздник"
      className="flex h-full min-h-0 w-full max-w-[506px] flex-col overflow-hidden rounded-card border border-line bg-surface px-6 pt-5 pb-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[18px] leading-[22px] font-bold text-ink">Новый праздник</h2>
          <p className="mt-1 text-[11.5px] leading-[14px] text-muted">
            Справочник · используется во всех годах
          </p>
        </div>
      </div>

      <form
        className="mt-6"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Input
          id="calendar-holiday-title"
          label="Название"
          labelClassName="text-[11.5px] leading-[14px] font-semibold text-muted"
          placeholder="Название праздника"
          value={title}
          maxLength={255}
          disabled={!canEdit || createMutation.isPending}
          error={fieldError}
          onChange={(event) => {
            setTitle(event.target.value);
            setFieldError(undefined);
            setFormError(undefined);
          }}
          className="text-[13px] font-medium"
        />

        <p className="mt-3 text-[12.5px] leading-[15px] font-medium text-ink">
          Название должно быть уникальным без учёта регистра
        </p>
        <p className="mt-1 text-[10.5px] leading-[13px] text-muted">
          Праздник сразу появится в списке и станет доступен для выбора в днях календаря
        </p>

        {formError ? (
          <div
            role="alert"
            className="mt-4 rounded-[10px] border border-danger-border bg-danger-soft px-3 py-2 text-[11px] leading-[15px] text-danger"
          >
            {formError}
          </div>
        ) : null}

        <div className="mt-8 flex items-center gap-3">
          <Button
            type="submit"
            fullWidth
            disabled={!canEdit || createMutation.isPending}
            className="h-11 text-[13px] font-bold"
          >
            {createMutation.isPending ? "Сохранение…" : "Сохранить"}
          </Button>
          <Button
            variant="secondary"
            onClick={onCancel}
            className="h-11 w-[130px] shrink-0 text-[13px] font-semibold"
          >
            Отмена
          </Button>
        </div>
      </form>

      <p className="mt-auto text-center text-[10.5px] leading-[13px] text-faint">
        Изменения попадут в справочник праздников
      </p>
    </section>
  );
}

type HolidayDetailsPanelProps = {
  holiday: CalendarHolidayBriefResponse;
  year: number;
  usedDates: readonly string[];
  usageDays: readonly CalendarDayResponse[];
  canEdit: boolean;
  onRequestDelete: (holiday: CalendarHolidayBriefResponse) => void;
};

function HolidayDetailsPanel({
  holiday,
  year,
  usedDates,
  usageDays,
  canEdit,
  onRequestDelete,
}: HolidayDetailsPanelProps) {
  const { notify } = useToast();
  const updateMutation = useUpdateHolidayMutation();
  const [title, setTitle] = useState(holiday.title);
  const [fieldError, setFieldError] = useState<string>();
  const [formError, setFormError] = useState<string>();

  const used = usedDates.length > 0;
  const sources = Array.from(new Set(usageDays.map((day) => day.source)));
  const createdAt = usageDays[0]?.created_at;
  const updatedAt = usageDays[0]?.updated_at;
  const isPending = updateMutation.isPending;

  const submit = async () => {
    if (!canEdit) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setFieldError("Укажите название праздника");
      setFormError(undefined);
      return;
    }
    if (trimmed.length > 255) {
      setFieldError("Название не должно превышать 255 символов");
      setFormError(undefined);
      return;
    }
    if (trimmed === holiday.title) {
      setFieldError(undefined);
      setFormError(undefined);
      notify({
        title: "Название не изменилось",
        description: holiday.title,
        tone: "info",
      });
      return;
    }

    setFieldError(undefined);
    setFormError(undefined);

    try {
      await updateMutation.mutateAsync({
        holidayId: holiday.id,
        payload: { title: trimmed },
      });
      notify({ title: "Праздник переименован", description: trimmed, tone: "success" });
    } catch (error) {
      if (isApiError(error) && error.status === 409) {
        setFormError(error.message || "Праздник с таким названием уже есть");
        return;
      }
      applyFormApiError(error, {
        fallbackMessage: "Не удалось переименовать праздник",
        onFieldErrors: (serverFields) => {
          const message = serverFields.title;
          if (message) {
            setFieldError(message);
            return true;
          }
          return false;
        },
        onFormError: setFormError,
      });
    }
  };

  const metaLine = used
    ? `${formatDateShort(usedDates[0] ?? "")} · Праздник`
    : "Праздник не используется в календаре";

  return (
    <section
      aria-label={`Праздник «${holiday.title}»`}
      className="flex h-full min-h-0 w-full max-w-[506px] flex-col overflow-hidden rounded-card border border-line bg-surface px-6 pt-5 pb-5"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 truncate text-[18px] leading-[22px] font-bold text-ink">
          {holiday.title}
        </h2>
        <HolidayStatusChip used={used} />
      </div>
      <p className="mt-1 text-[11.5px] leading-[14px] text-muted">
        {used
          ? `Праздник · источник ${sources.join(", ")}`
          : `Праздник · не используется в ${year}`}
      </p>

      <div className="mt-[14px] h-[150px] shrink-0 rounded-[12px] border border-[#D9D5C8] bg-surface-soft p-4">
        <p className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
          В календаре {year}
        </p>
        <p className="mt-1 text-[22px] leading-[27px] font-bold text-ink">
          {usedDates.length} {daysWord(usedDates.length)}
        </p>
        <p className="mt-1.5 line-clamp-2 text-[11.5px] leading-[15px] text-muted">
          {used
            ? usedDates.map((date) => formatDateShort(date)).join(", ") + " · Праздник"
            : "Даты появятся, когда праздник будет выбран для дня-праздника"}
        </p>
        <div className="mt-3.5 h-px w-full bg-line" />
        <p className="mt-3 text-[10.5px] leading-[13px] text-faint">
          {used
            ? `Удаление недоступно, пока праздник используется`
            : "Праздник не используется — его можно удалить"}
        </p>
      </div>

      <form
        className="mt-7"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Input
          id={`calendar-holiday-rename-${holiday.id}`}
          label="Название"
          labelClassName="text-[11.5px] leading-[14px] font-semibold text-muted"
          value={title}
          maxLength={255}
          disabled={!canEdit || isPending}
          error={fieldError}
          onChange={(event) => {
            setTitle(event.target.value);
            setFieldError(undefined);
            setFormError(undefined);
          }}
          className="text-[13px] font-medium"
        />

        <p className="mt-5 text-[12.5px] leading-[15px] font-medium text-ink">
          Переименование затронет все дни календаря
        </p>
        <p className="mt-1 text-[10.5px] leading-[13px] text-muted">
          Новое имя появится там, где выбран этот праздник
        </p>

        <div className="mt-5 h-px w-full bg-line" />

        <p className="mt-4 text-[14px] leading-[17px] font-bold text-ink">
          Дни в календаре {year}
        </p>
        <p className="mt-1 text-[10px] leading-[12px] text-faint">{metaLine}</p>

        <dl className="mt-4 space-y-3">
          {[
            { label: "Источник", value: sources.length > 0 ? sources.join(", ") : "—" },
            { label: "Создан", value: used ? formatIsoDate(createdAt) : "—" },
            { label: "Изменён", value: used ? formatIsoDate(updatedAt) : "—" },
          ].map((row) => (
            <div key={row.label} className="flex h-[15px] items-center justify-between gap-4">
              <dt className="text-[12px] leading-[15px] text-ink-soft">{row.label}</dt>
              <dd className="text-[12px] leading-[15px] font-semibold text-ink">{row.value}</dd>
            </div>
          ))}
        </dl>
      </form>

      <div className="mt-auto pt-5">
        <div
          className={cn(
            "flex min-h-16 items-center gap-3 rounded-[12px] px-3.5 py-3",
            used ? "bg-accent-soft" : "border border-line bg-surface-soft",
          )}
        >
          <Info aria-hidden size={16} strokeWidth={1.5} className="shrink-0 text-ink" />
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] leading-[15px] font-semibold text-ink">
              {used ? "Удаление недоступно" : "Праздник не используется"}
            </p>
            <p className="mt-1 text-[10.5px] leading-[13px] text-muted">
              {used
                ? `Праздник используется в ${usedDates.length} ${pluralize(usedDates.length, [
                    "дне",
                    "днях",
                    "днях",
                  ])} календаря`
                : "Его можно удалить из справочника без изменения дней"}
            </p>
          </div>
          {canEdit && !used ? (
            <button
              type="button"
              onClick={() => onRequestDelete(holiday)}
              className="shrink-0 rounded-[8px] px-2 py-1 text-[11px] leading-[13px] font-semibold text-danger transition-colors hover:bg-danger-soft"
            >
              Удалить
            </button>
          ) : null}
        </div>

        {formError ? (
          <div
            role="alert"
            className="mt-3 rounded-[10px] border border-danger-border bg-danger-soft px-3 py-2 text-[11px] leading-[15px] text-danger"
          >
            {formError}
          </div>
        ) : null}

        {canEdit ? (
          <Button
            onClick={() => {
              void submit();
            }}
            disabled={isPending}
            fullWidth
            className="mt-7 h-11 text-[13px] font-bold"
          >
            {isPending ? "Сохранение…" : "Сохранить"}
          </Button>
        ) : (
          <p className="mt-7 rounded-[10px] border border-line bg-surface-soft px-3 py-2.5 text-center text-[11px] leading-[15px] text-muted">
            Только просмотр: изменение справочника доступно администратору
          </p>
        )}
        <p className="mt-5 text-center text-[10.5px] leading-[13px] text-faint">
          Изменения попадут в календарь {year}
        </p>
      </div>
    </section>
  );
}

/** A7 · вкладка «Праздники»: справочник (макет 5851) с панелью выбранного праздника. */
export function HolidaysTab({ year, days, canEdit, mode, onModeChange }: HolidaysTabProps) {
  const { notify } = useToast();
  const holidaysQuery = useHolidaysQuery();
  const deleteMutation = useDeleteHolidayMutation();

  const [search, setSearch] = useState("");
  const [holidayToDelete, setHolidayToDelete] = useState<CalendarHolidayBriefResponse | null>(
    null,
  );

  const holidays = useMemo(() => holidaysQuery.data ?? [], [holidaysQuery.data]);

  const usage = useMemo(() => {
    const counters = new Map<number, CalendarDayResponse[]>();
    for (const day of days) {
      if (!day.holiday) continue;
      const list = counters.get(day.holiday.id) ?? [];
      list.push(day);
      counters.set(day.holiday.id, list);
    }
    for (const list of counters.values()) {
      list.sort((left, right) => left.day_date.localeCompare(right.day_date));
    }
    return counters;
  }, [days]);

  const usedIds = useMemo(() => new Set(usage.keys()), [usage]);
  const usedCount = holidays.filter((holiday) => usedIds.has(holiday.id)).length;
  const unusedCount = holidays.length - usedCount;
  const holidayDaysInYear = days.filter((day) => day.day_type === "holiday").length;

  const searchTrimmed = search.trim().toLowerCase();
  const filteredHolidays = searchTrimmed
    ? holidays.filter((holiday) => holiday.title.toLowerCase().includes(searchTrimmed))
    : holidays;

  const isCreate = mode?.kind === "create";
  const selectedHoliday = useMemo(() => {
    if (mode?.kind === "edit") {
      const exact = holidays.find((holiday) => holiday.id === mode.id);
      if (exact) return exact;
    }
    return holidays[0] ?? null;
  }, [holidays, mode]);

  const confirmDelete = async () => {
    if (!holidayToDelete) return;
    const target = holidayToDelete;
    try {
      await deleteMutation.mutateAsync(target.id);
      setHolidayToDelete(null);
      if (mode?.kind === "edit" && mode.id === target.id) {
        onModeChange(null);
      }
      notify({ title: "Праздник удалён", description: target.title, tone: "success" });
    } catch (error) {
      setHolidayToDelete(null);
      if (isApiError(error) && error.status === 409) {
        notify({
          title: "Нельзя удалить праздник",
          description:
            error.message ||
            "Праздник используется в днях календаря — сначала уберите ссылки в днях",
          tone: "error",
        });
        return;
      }
      notify({
        title: "Не удалось удалить праздник",
        description: isApiError(error) ? error.message : "Попробуйте повторить позже",
        tone: "error",
      });
    }
  };

  const loadErrorMessage = isApiError(holidaysQuery.error)
    ? holidaysQuery.error.message
    : "Не удалось загрузить справочник праздников";

  const stats = [
    { value: holidays.length, label: "праздников в справочнике" },
    { value: holidayDaysInYear, label: `дней-праздников в ${year}` },
    { value: usedCount, label: `используются в ${year}` },
    { value: unusedCount, label: "не используются" },
  ];

  let rightPanel;
  if (holidaysQuery.isPending) {
    rightPanel = (
      <div className="h-full min-h-0 w-full max-w-[506px]">
        <Skeleton className="h-full w-full rounded-card" />
      </div>
    );
  } else if (holidaysQuery.isError) {
    rightPanel = null;
  } else if (isCreate || (holidays.length === 0 && canEdit)) {
    rightPanel = (
      <CreateHolidayPanel
        canEdit={canEdit}
        onCreated={() => onModeChange(null)}
        onCancel={() => onModeChange(null)}
      />
    );
  } else if (selectedHoliday) {
    const usageDays = usage.get(selectedHoliday.id) ?? [];
    rightPanel = (
      <HolidayDetailsPanel
        key={`${selectedHoliday.id}-${selectedHoliday.title}`}
        holiday={selectedHoliday}
        year={year}
        usageDays={usageDays}
        usedDates={usageDays.map((day) => day.day_date)}
        canEdit={canEdit}
        onRequestDelete={setHolidayToDelete}
      />
    );
  } else {
    rightPanel = (
      <section className="flex h-full min-h-0 w-full max-w-[506px] flex-col items-center justify-center rounded-card border border-line bg-surface px-6 text-center">
        <p className="text-[14px] font-semibold text-ink">Праздников пока нет</p>
        <p className="mt-1.5 max-w-[320px] text-[12px] leading-[16px] text-muted">
          {canEdit
            ? "Нажмите «Добавить праздник», чтобы создать первый праздник справочника."
            : "Администратор ещё не заполнил справочник праздников."}
        </p>
      </section>
    );
  }

  const rowsGrid = "grid-cols-[minmax(0,360px)_160px_120px_minmax(0,1fr)]";

  return (
    <>
      <div className="mt-3 grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1010px)_506px]">
        <section
          aria-label="Справочник праздников"
          className="flex h-full min-h-0 w-full max-w-[1010px] flex-col overflow-hidden rounded-card border border-line bg-surface"
        >
          <div className="shrink-0 px-6 pt-5">
            <div className="grid grid-cols-4 gap-4">
              {stats.map((stat) => (
                <div
                  key={stat.label}
                  className="flex h-[72px] flex-col rounded-[12px] bg-surface-soft px-[14px] pt-[10px]"
                >
                  <span className="text-[24px] leading-[29px] font-bold text-ink">
                    {stat.value}
                  </span>
                  <span className="mt-[7px] truncate text-[10px] leading-[12px] text-muted">
                    {stat.label}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-3 flex h-9 items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <h2 className="text-[13px] leading-[16px] font-semibold text-ink">
                  Все праздники
                </h2>
                <span className="inline-flex h-[22px] min-w-[34px] items-center justify-center rounded-[11px] bg-accent-soft px-2 text-[11px] leading-[13px] font-bold text-ink">
                  {holidays.length}
                </span>
              </div>

              <div className="relative w-[306px] shrink-0">
                <Search
                  aria-hidden
                  size={14}
                  strokeWidth={1.5}
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint"
                />
                <input
                  type="search"
                  aria-label="Поиск праздника"
                  placeholder="Поиск праздника"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  className="h-9 w-full rounded-[10px] border border-line bg-surface-soft pr-3 pl-9 text-[11.5px] leading-[14px] text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                />
              </div>
            </div>

            <div
              className={cn(
                "mt-[10px] grid h-[11px] items-start text-[9.5px] leading-[11px] font-bold tracking-[0.06em] text-faint uppercase",
                rowsGrid,
              )}
            >
              <span>Праздник</span>
              <span>Используется в</span>
              <span>Дней</span>
              <span>Статус</span>
            </div>
          </div>

          {holidaysQuery.isPending ? (
            <div className="mt-[15px] flex flex-col gap-2 px-6">
              {Array.from({ length: 8 }, (_, index) => (
                <Skeleton key={index} className="h-10 w-full" />
              ))}
            </div>
          ) : holidaysQuery.isError ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
              <p className="text-[14px] font-semibold text-ink">
                Не удалось загрузить праздники
              </p>
              <p className="max-w-[360px] text-[12px] leading-[16px] text-muted">
                {loadErrorMessage}
              </p>
              <Button
                variant="secondary"
                onClick={() => {
                  void holidaysQuery.refetch();
                }}
              >
                Повторить
              </Button>
            </div>
          ) : filteredHolidays.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-6 py-12 text-center">
              <p className="text-[14px] font-semibold text-ink">
                {holidays.length === 0 ? "Праздников пока нет" : "Праздники не найдены"}
              </p>
              <p className="max-w-[360px] text-[12px] leading-[16px] text-muted">
                {holidays.length === 0
                  ? canEdit
                    ? "Нажмите «Добавить праздник», чтобы создать первый праздник справочника."
                    : "Администратор ещё не заполнил справочник праздников."
                  : "Попробуйте изменить запрос поиска"}
              </p>
            </div>
          ) : (
            <div className="mt-[15px] min-h-0 flex-1 overflow-y-auto">
              {filteredHolidays.map((holiday) => {
                const usageDays = usage.get(holiday.id) ?? [];
                const used = usageDays.length > 0;
                const selected =
                  !isCreate && selectedHoliday?.id === holiday.id;
                return (
                  <button
                    key={holiday.id}
                    type="button"
                    onClick={() => onModeChange({ kind: "edit", id: holiday.id })}
                    aria-pressed={selected}
                    className={cn(
                      "relative grid h-12 w-full items-center px-6 text-left transition-colors hover:bg-surface-soft",
                      rowsGrid,
                      selected && "bg-surface-soft",
                    )}
                  >
                    {selected ? (
                      <span
                        aria-hidden
                        className="absolute top-0 left-0 h-12 w-[3px] bg-accent"
                      />
                    ) : null}
                    <span className="truncate pr-4 text-[12.5px] leading-[15px] font-semibold text-ink">
                      {holiday.title}
                    </span>
                    <span className="text-[11.5px] leading-[14px] text-ink-soft">
                      {used ? year : "—"}
                    </span>
                    <span className="text-[11.5px] leading-[14px] font-medium text-ink-soft">
                      {usageDays.length}
                    </span>
                    <span>
                      <HolidayStatusChip used={used} />
                    </span>
                    <span
                      aria-hidden
                      className="absolute right-6 bottom-0 left-6 h-px bg-line-soft"
                    />
                  </button>
                );
              })}
            </div>
          )}

          <div className="mt-auto shrink-0 px-6">
            <div className="h-px w-full bg-line" />
            <p className="pt-2.5 pb-[55px] text-[10.5px] leading-[13px] text-muted">
              Показано {filteredHolidays.length} из {holidays.length}{" "}
              {holidaysWord(holidays.length)}
            </p>
          </div>
        </section>

        {rightPanel}
      </div>

      <ConfirmModal
        open={holidayToDelete !== null}
        title="Удалить праздник?"
        description={
          holidayToDelete
            ? `Праздник «${holidayToDelete.title}» будет удалён из справочника. Праздник, на который ссылаются дни календаря, удалить нельзя.`
            : undefined
        }
        confirmLabel="Удалить"
        isLoading={deleteMutation.isPending}
        onConfirm={confirmDelete}
        onCancel={() => setHolidayToDelete(null)}
      />
    </>
  );
}
