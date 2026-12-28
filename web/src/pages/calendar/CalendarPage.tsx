import { Download, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useAuth } from "@/app/providers/useAuth";
import { useSelectedYear } from "@/app/providers/useSelectedYear";
import { useToast } from "@/app/providers/useToast";
import { useCalendarQuery } from "@/entities/calendar";
import {
  AddExceptionModal,
  buildCalendarXml,
  CalendarCard,
  DayPanel,
  ExceptionsModal,
  formatDays,
  getDaysInYear,
  getDefaultDateForMonth,
  getMonthDays,
  ImportCard,
  MONTHS_NOMINATIVE,
  MonthView,
  sortDaysByDate,
} from "@/features/calendar";
import { isApiError } from "@/shared/api/errors";
import type { CalendarDayResponse } from "@/shared/api/types";
import { formatDateShort, parseCalendarDate, toCalendarDate } from "@/shared/lib/date";
import { Button, Skeleton } from "@/shared/ui";

/**
 * A6–A7 · Производственный календарь (`/admin/calendar`).
 * Годовой вид (A6) с загрузкой XML и детальный вид месяца (A7).
 */
export function CalendarPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const { selectedYear: year, setSelectedYear } = useSelectedYear();
  const canEdit = user?.systemRole === "admin";

  const calendarQuery = useCalendarQuery({ year });
  const [month, setMonth] = useState<number | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [allDaysOpen, setAllDaysOpen] = useState(false);
  const [panelResetKey, setPanelResetKey] = useState(0);
  const [addModal, setAddModal] = useState<{ date: string; key: number } | null>(null);
  const skipYearResetRef = useRef(false);
  const importSectionRef = useRef<HTMLDivElement | null>(null);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);

  const isMonthView = month !== null;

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

  const openImportFilePicker = () => {
    importSectionRef.current?.scrollIntoView?.({
      behavior: "smooth",
      block: "center",
    });
    importFileInputRef.current?.click();
  };

  const isPending = calendarQuery.isPending;
  const isError = calendarQuery.isError;
  const totalDays = getDaysInYear(year);

  let subline: string;
  if (isMonthView && month !== null) {
    subline = `Производственный календарь · месяц · ${formatDays(getMonthDays(year, month))}`;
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
    isMonthView && month !== null
      ? `${MONTHS_NOMINATIVE[month]} ${year}`
      : `Производственный календарь ${year}`;

  let headerActions: ReactNode = null;
  if (isMonthView) {
    if (canEdit) {
      headerActions = (
        <Button
          variant="secondary"
          onClick={handleOpenAddException}
          className="h-10 w-full shrink-0 whitespace-nowrap px-4 text-[13px] font-semibold sm:h-11 sm:w-[220px]"
        >
          <Plus aria-hidden size={16} strokeWidth={1.8} />
          Добавить исключение
        </Button>
      );
    }
  } else {
    headerActions = (
      <div className="flex w-full items-center gap-2 sm:w-auto sm:gap-3">
        <Button
          variant="secondary"
          onClick={handleDownloadXml}
          className="h-10 min-w-0 flex-1 px-3 text-[13px] font-semibold sm:h-11 sm:w-[160px] sm:flex-none sm:px-4"
        >
          <Download aria-hidden size={16} strokeWidth={1.6} />
          Скачать XML
        </Button>
        {canEdit ? (
          <Button
            onClick={openImportFilePicker}
            className="h-10 min-w-0 flex-1 px-3 text-[13px] font-bold sm:h-11 sm:w-[170px] sm:flex-none sm:px-4"
          >
            Загрузить XML
          </Button>
        ) : null}
      </div>
    );
  }

  let content: ReactNode;
  if (isPending) {
    content = canEdit ? (
      <div className="mt-3 grid gap-4 xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(0,1fr)_506px] xl:grid-rows-[minmax(0,1fr)] xl:gap-5">
        <Skeleton className="h-[360px] w-full rounded-card xl:h-full xl:min-h-0" />
        <Skeleton className="h-[360px] w-full rounded-card xl:h-full xl:min-h-0" />
      </div>
    ) : (
      <div className="mt-3 grid gap-4 xl:min-h-0 xl:flex-1 xl:grid-rows-[minmax(0,1fr)] xl:gap-5">
        <Skeleton className="h-[360px] w-full rounded-card xl:h-full xl:min-h-0" />
      </div>
    );
  } else if (isError) {
    const message = isApiError(calendarQuery.error)
      ? calendarQuery.error.message
      : "Проверьте соединение и попробуйте ещё раз";
    content = (
      <section className="mt-3 flex min-h-[360px] w-full flex-col items-center justify-center gap-3 rounded-card border border-line bg-surface px-6 py-12 text-center">
        <h2 className="text-[18px] font-bold leading-[22px] text-ink">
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
      <div className="mt-3 grid gap-4 xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(0,1fr)_506px] xl:grid-rows-[minmax(0,1fr)] xl:gap-5">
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
          canEdit={canEdit}
        />
      </div>
    );
  } else {
    content = canEdit ? (
      <div className="mt-3 grid gap-4 xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(0,1fr)_506px] xl:grid-rows-[minmax(0,1fr)] xl:gap-5">
        <CalendarCard
          year={year}
          days={days}
          canEdit={canEdit}
          onOpenMonth={handleOpenMonth}
          onOpenAllDays={() => setAllDaysOpen(true)}
          onAddException={handleOpenAddException}
        />
        <div ref={importSectionRef} className="w-full xl:h-full xl:min-h-0">
          <ImportCard
            key={year}
            year={year}
            meta={meta}
            days={days}
            fileInputRef={importFileInputRef}
          />
        </div>
      </div>
    ) : (
      <div className="mt-3 grid gap-4 xl:min-h-0 xl:flex-1 xl:grid-rows-[minmax(0,1fr)] xl:gap-5">
        <CalendarCard
          year={year}
          days={days}
          canEdit={canEdit}
          onOpenMonth={handleOpenMonth}
          onOpenAllDays={() => setAllDaysOpen(true)}
          onAddException={handleOpenAddException}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col xl:min-h-0 xl:flex-1">
      <div className="shrink-0">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0">
            <h1 className="text-[26px] font-bold leading-[32px] tracking-[-0.01em] text-ink sm:text-[30px] sm:leading-[36px]">
              {title}
            </h1>
            <p className="mt-2 text-[13.5px] leading-[18px] text-muted">{subline}</p>
          </div>
          {headerActions ? (
            <div className="flex w-full shrink-0 flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap sm:gap-3 sm:pt-2.5">
              {headerActions}
            </div>
          ) : null}
        </header>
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
          onClose={() => setAddModal(null)}
          onSaved={handleExceptionSaved}
        />
      ) : null}
    </div>
  );
}
