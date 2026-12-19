import { Download, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useAuth } from "@/app/providers/useAuth";
import { useSelectedYear } from "@/app/providers/useSelectedYear";
import { useToast } from "@/app/providers/useToast";
import { useCalendarQuery, useHolidaysQuery } from "@/entities/calendar";
import {
  AddExceptionModal,
  buildCalendarXml,
  CalendarCard,
  CalendarTabs,
  DayPanel,
  ExceptionsModal,
  formatDays,
  getDaysInYear,
  getDefaultDateForMonth,
  getMonthDays,
  HolidaysTab,
  ImportCard,
  MONTHS_NOMINATIVE,
  MonthView,
  sortDaysByDate,
  type CalendarTab,
  type HolidayPanelMode,
} from "@/features/calendar";
import { isApiError } from "@/shared/api/errors";
import type { CalendarDayResponse } from "@/shared/api/types";
import { formatDateShort, parseCalendarDate, toCalendarDate } from "@/shared/lib/date";
import { pluralize } from "@/shared/lib/format";
import { Button, Skeleton } from "@/shared/ui";

/**
 * A6–A7 · Производственный календарь (`/admin/calendar`).
 * Годовой вид (A6) с загрузкой XML, детальный вид месяца (A7) и вкладка «Праздники».
 */
export function CalendarPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const { selectedYear: year, setSelectedYear } = useSelectedYear();
  const canEdit = user?.systemRole === "admin";

  const calendarQuery = useCalendarQuery({ year });
  const [tab, setTab] = useState<CalendarTab>("calendar");
  const [month, setMonth] = useState<number | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [allDaysOpen, setAllDaysOpen] = useState(false);
  const [panelResetKey, setPanelResetKey] = useState(0);
  const [addModal, setAddModal] = useState<{ date: string; key: number } | null>(null);
  const [holidayMode, setHolidayMode] = useState<HolidayPanelMode>(null);
  const skipYearResetRef = useRef(false);
  const importSectionRef = useRef<HTMLDivElement | null>(null);

  const isMonthView = tab === "calendar" && month !== null;
  const holidaysQuery = useHolidaysQuery({
    enabled: isMonthView || tab === "holidays" || addModal !== null,
  });
  const holidays = holidaysQuery.data ?? [];

  const days = useMemo(
    () => sortDaysByDate(calendarQuery.data?.days ?? []),
    [calendarQuery.data?.days],
  );
  const meta = useMemo(
    () => calendarQuery.data?.years.find((item) => item.year === year),
    [calendarQuery.data?.years, year],
  );

  // При смене года из шапки возвращаемся к годовому виду.
  useEffect(() => {
    if (skipYearResetRef.current) {
      skipYearResetRef.current = false;
      return;
    }
    setMonth(null);
    setSelectedDate(null);
    setAllDaysOpen(false);
    setAddModal(null);
    setHolidayMode(null);
  }, [year]);

  const goToMonth = (targetYear: number, targetMonth: number, date?: string) => {
    if (targetYear < 1900 || targetYear > 2100) return;
    if (targetYear !== year) {
      skipYearResetRef.current = true;
      setSelectedYear(targetYear);
    }
    setMonth(targetMonth);
    setSelectedDate(date ?? getDefaultDateForMonth(targetYear, targetMonth));
    setPanelResetKey((current) => current + 1);
  };

  const handleOpenMonth = (targetMonth: number) => {
    goToMonth(year, targetMonth);
  };

  const handleSelectDate = (date: string) => {
    const parsed = parseCalendarDate(date);
    goToMonth(parsed.getUTCFullYear(), parsed.getUTCMonth(), date);
  };

  const handleBackToYear = () => {
    setMonth(null);
    setSelectedDate(null);
    setAllDaysOpen(false);
  };

  const handlePrevMonth = () => {
    const currentMonth = month ?? 0;
    if (currentMonth === 0) {
      goToMonth(year - 1, 11);
    } else {
      goToMonth(year, currentMonth - 1);
    }
  };

  const handleNextMonth = () => {
    const currentMonth = month ?? 11;
    if (currentMonth === 11) {
      goToMonth(year + 1, 0);
    } else {
      goToMonth(year, currentMonth + 1);
    }
  };

  const handleToday = () => {
    const today = toCalendarDate(new Date());
    const parsed = parseCalendarDate(today);
    goToMonth(parsed.getUTCFullYear(), parsed.getUTCMonth(), today);
  };

  const handleTabChange = (nextTab: CalendarTab) => {
    if (nextTab === tab) return;
    setTab(nextTab);
    setMonth(null);
    setSelectedDate(null);
    setAllDaysOpen(false);
    setHolidayMode(null);
  };

  const handleOpenAddException = () => {
    if (!canEdit) return;
    const today = toCalendarDate(new Date());
    const todayParsed = parseCalendarDate(today);
    let targetDate: string;
    if (isMonthView && month !== null) {
      const prefix = `${year}-${String(month + 1).padStart(2, "0")}-`;
      targetDate =
        selectedDate && selectedDate.startsWith(prefix)
          ? selectedDate
          : getDefaultDateForMonth(year, month);
    } else if (todayParsed.getUTCFullYear() === year) {
      targetDate = today;
    } else {
      targetDate = `${year}-01-01`;
    }
    setAllDaysOpen(false);
    setAddModal((current) => ({ date: targetDate, key: (current?.key ?? 0) + 1 }));
  };

  const handleExceptionSaved = (date: string) => {
    setAddModal(null);
    const parsed = parseCalendarDate(date);
    const targetYear = parsed.getUTCFullYear();
    const targetMonth = parsed.getUTCMonth();
    if (isMonthView) {
      goToMonth(targetYear, targetMonth, date);
    } else if (targetYear !== year) {
      setSelectedYear(targetYear);
    }
  };

  const handleSelectDayFromModal = (day: CalendarDayResponse) => {
    setAllDaysOpen(false);
    const parsed = parseCalendarDate(day.day_date);
    goToMonth(parsed.getUTCFullYear(), parsed.getUTCMonth(), day.day_date);
  };

  const handleDownloadXml = () => {
    const xml = buildCalendarXml(year, meta, days);
    const fileName = `calendar-${year}.xml`;
    try {
      const blob = new Blob([xml], { type: "application/xml;charset=utf-8" });
      if (typeof URL.createObjectURL !== "function") {
        throw new Error("Blob URL недоступен");
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      notify({ title: "XML скачан", description: fileName, tone: "success" });
    } catch {
      notify({
        title: "XML сформирован",
        description: `${fileName} · дней-исключений: ${days.length}`,
        tone: "info",
      });
    }
  };

  const scrollToImport = () => {
    importSectionRef.current?.scrollIntoView?.({
      behavior: "smooth",
      block: "center",
    });
  };

  const isPending = calendarQuery.isPending;
  const isError = calendarQuery.isError;
  const totalDays = getDaysInYear(year);

  let subline: string;
  if (tab === "holidays") {
    if (holidaysQuery.isPending) {
      subline = "Загрузка справочника праздников…";
    } else if (holidaysQuery.isError) {
      subline = "Справочник праздников · не удалось загрузить";
    } else {
      const usedIds = new Set(
        days
          .map((day) => day.holiday?.id)
          .filter((id): id is number => typeof id === "number"),
      );
      const unusedCount = holidays.filter((holiday) => !usedIds.has(holiday.id)).length;
      subline = `Справочник · ${holidays.length} ${pluralize(holidays.length, [
        "праздник",
        "праздника",
        "праздников",
      ])} · ${unusedCount} не используются`;
    }
  } else if (isMonthView && month !== null) {
    subline = `Производственный календарь · месяц · ${formatDays(
      getMonthDays(year, month),
    )}`;
  } else if (isPending) {
    subline = "Загрузка календаря…";
  } else if (isError) {
    subline = `Не удалось загрузить календарь · ${formatDays(totalDays)} в году`;
  } else if (!meta) {
    subline = `Не загружен · ${formatDays(totalDays)} в году`;
  } else if (meta.xml_date) {
    subline = `Загружен · редакция ${formatDateShort(meta.xml_date)} · ${formatDays(
      totalDays,
    )} в году`;
  } else {
    subline = `Загружен · редакция не указана · ${formatDays(totalDays)} в году`;
  }

  const title =
    tab === "holidays"
      ? "Праздники"
      : isMonthView && month !== null
        ? `${MONTHS_NOMINATIVE[month]} ${year}`
        : `Производственный календарь ${year}`;

  let headerActions: ReactNode = null;
  if (tab === "holidays") {
    if (canEdit) {
      headerActions = (
        <Button
          variant="secondary"
          onClick={() => setHolidayMode({ kind: "create" })}
          className="h-11 w-[220px] shrink-0 px-4 text-[13px] font-semibold whitespace-nowrap"
        >
          <Plus aria-hidden size={16} strokeWidth={1.8} />
          Добавить праздник
        </Button>
      );
    }
  } else if (tab === "calendar") {
    if (isMonthView) {
      if (canEdit) {
        headerActions = (
          <Button
            variant="secondary"
            onClick={handleOpenAddException}
            className="h-11 w-[220px] shrink-0 px-4 text-[13px] font-semibold whitespace-nowrap"
          >
            <Plus aria-hidden size={16} strokeWidth={1.8} />
            Добавить исключение
          </Button>
        );
      }
    } else {
      headerActions = (
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            onClick={handleDownloadXml}
            className="h-11 w-[160px] px-4 text-[13px] font-semibold"
          >
            <Download aria-hidden size={16} strokeWidth={1.6} />
            Скачать XML
          </Button>
          {canEdit ? (
            <Button
              onClick={scrollToImport}
              className="h-11 w-[170px] px-4 text-[13px] font-bold"
            >
              Загрузить XML
            </Button>
          ) : null}
        </div>
      );
    }
  }

  let content: ReactNode;
  if (tab === "holidays") {
    content = (
      <HolidaysTab
        year={year}
        days={days}
        canEdit={canEdit}
        mode={holidayMode}
        onModeChange={setHolidayMode}
      />
    );
  } else if (isPending) {
    content = (
      <div className="mt-3 grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1010px)_506px]">
        <Skeleton className="h-full min-h-0 w-full max-w-[1010px] rounded-card" />
        {canEdit ? (
          <Skeleton className="h-full min-h-0 w-full max-w-[506px] rounded-card" />
        ) : null}
      </div>
    );
  } else if (isError) {
    const message = isApiError(calendarQuery.error)
      ? calendarQuery.error.message
      : "Проверьте соединение и попробуйте ещё раз";
    content = (
      <section className="mt-3 flex min-h-[360px] w-full max-w-[1010px] flex-col items-center justify-center gap-3 rounded-card border border-line bg-surface px-6 py-12 text-center">
        <h2 className="text-[18px] leading-[22px] font-bold text-ink">
          Не удалось загрузить производственный календарь
        </h2>
        <p className="max-w-[420px] text-[12.5px] leading-[17px] text-muted">{message}</p>
        <Button
          variant="secondary"
          onClick={() => {
            void calendarQuery.refetch();
          }}
        >
          Повторить
        </Button>
      </section>
    );
  } else if (isMonthView && month !== null) {
    const activeDate = selectedDate ?? getDefaultDateForMonth(year, month);
    content = (
      <div className="mt-3 grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1010px)_506px]">
        <MonthView
          year={year}
          month={month}
          days={days}
          selectedDate={activeDate}
          onSelectDate={handleSelectDate}
          onBack={handleBackToYear}
          onPrevMonth={handlePrevMonth}
          onNextMonth={handleNextMonth}
          onToday={handleToday}
        />
        <DayPanel
          key={`${activeDate}-${panelResetKey}`}
          date={activeDate}
          days={days}
          holidays={holidays}
          canEdit={canEdit}
        />
      </div>
    );
  } else {
    content = (
      <div
        className={
          canEdit
            ? "mt-3 grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1010px)_506px]"
            : "mt-3 grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1010px)]"
        }
      >
        <CalendarCard
          year={year}
          days={days}
          canEdit={canEdit}
          onOpenMonth={handleOpenMonth}
          onOpenAllDays={() => setAllDaysOpen(true)}
          onAddException={handleOpenAddException}
        />
        {canEdit ? (
          <div ref={importSectionRef} className="w-full max-w-[506px]">
            <ImportCard key={year} year={year} meta={meta} days={days} />
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0">
        <header className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[30px] leading-[36px] font-bold tracking-[-0.01em] text-ink">
              {title}
            </h1>
            <p className="mt-2 text-[13.5px] leading-[18px] text-muted">{subline}</p>
          </div>
          {headerActions ? (
            <div className="flex shrink-0 items-center gap-3 pt-2.5">{headerActions}</div>
          ) : null}
        </header>

        <div className="mt-3 flex justify-start xl:-mt-9 xl:max-w-[1010px] xl:justify-end">
          <CalendarTabs value={tab} onChange={handleTabChange} />
        </div>
      </div>

      {content}

      <ExceptionsModal
        open={allDaysOpen}
        year={year}
        days={days}
        onClose={() => setAllDaysOpen(false)}
        onSelectDay={handleSelectDayFromModal}
      />

      {addModal ? (
        <AddExceptionModal
          key={addModal.key}
          year={year}
          initialDate={addModal.date}
          days={days}
          holidays={holidays}
          onClose={() => setAddModal(null)}
          onSaved={handleExceptionSaved}
        />
      ) : null}
    </div>
  );
}
