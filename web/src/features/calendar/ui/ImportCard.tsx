import { Check, Info, Upload } from "lucide-react";
import { useRef, useState, type DragEvent, type KeyboardEvent } from "react";

import { useToast } from "@/app/providers/useToast";
import { useImportCalendarMutation } from "@/entities/calendar";
import { isApiError } from "@/shared/api/errors";
import type {
  CalendarDayResponse,
  CalendarImportResponse,
  CalendarYearMetaResponse,
} from "@/shared/api/types";
import { formatDateRu } from "@/shared/lib/date";
import { pluralize } from "@/shared/lib/format";
import { Button, ConfirmModal, Input, Modal } from "@/shared/ui";

import { formatImportedAt, sortDaysByDate } from "../model/calendarDays";

const MAX_FILE_SIZE = 1_048_576;

type ImportCardProps = {
  year: number;
  meta?: CalendarYearMetaResponse;
  days: readonly CalendarDayResponse[];
  onImported?: (result: CalendarImportResponse) => void;
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  const kilobytes = bytes / 1024;
  return `${kilobytes >= 10 ? Math.round(kilobytes) : kilobytes.toFixed(1)} КБ`;
}

/** A6 · панель загрузки XML производственного календаря. */
export function ImportCard({ year, meta, days, onImported }: ImportCardProps) {
  const { notify } = useToast();
  const importMutation = useImportCalendarMutation();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string>();
  const [expectedYear, setExpectedYear] = useState(String(year));
  const [overwriteManual, setOverwriteManual] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [errorDetails, setErrorDetails] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [importResult, setImportResult] = useState<CalendarImportResponse | null>(null);
  const [skippedOpen, setSkippedOpen] = useState(false);

  const manualDays = days.filter((day) => day.source === "manual");
  const manualCount = manualDays.length;
  const sortedDays = sortDaysByDate(days);

  const pickFile = (nextFile: File | null | undefined) => {
    setError(undefined);
    setErrorDetails([]);
    if (!nextFile) return;

    const isXml =
      nextFile.name.toLowerCase().endsWith(".xml") ||
      nextFile.type.includes("xml");
    if (!isXml) {
      setFile(null);
      setFileError("Выберите файл в формате XML");
      return;
    }
    if (nextFile.size > MAX_FILE_SIZE) {
      setFile(null);
      setFileError("Файл больше 1 МБ — выберите файл меньшего размера");
      return;
    }

    setFileError(undefined);
    setFile(nextFile);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    pickFile(event.dataTransfer.files.item(0));
  };

  const handleDropZoneKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      fileInputRef.current?.click();
    }
  };

  const describeImportError = (caught: unknown): { message: string; details: string[] } => {
    if (!isApiError(caught)) {
      return { message: "Не удалось импортировать календарь. Попробуйте позже", details: [] };
    }
    if (caught.status === 413) {
      return {
        message: "Файл больше 1 МБ — выберите файл меньше 1 МБ",
        details: [],
      };
    }
    if (caught.isValidation && caught.issues.length > 0) {
      const details = caught.issues
        .map((issue) =>
          issue.loc.length > 0
            ? `${issue.loc.filter((part) => part !== "body").join(".")}: ${issue.msg}`
            : issue.msg,
        )
        .filter(Boolean);
      return {
        message:
          caught.issues[0]?.msg ??
          caught.message ??
          "Некорректный XML или структура файла",
        details,
      };
    }
    return {
      message: caught.message || "Не удалось импортировать календарь",
      details: [],
    };
  };

  const runImport = async (overwrite: boolean) => {
    if (!file) return;

    const trimmedYear = expectedYear.trim();
    let parsedYear: number | undefined;
    if (trimmedYear !== "") {
      const value = Number(trimmedYear);
      if (!Number.isInteger(value) || value < 1900 || value > 2100) {
        setError("Укажите корректный ожидаемый год (1900–2100)");
        setErrorDetails([]);
        return;
      }
      parsedYear = value;
    }

    setError(undefined);
    setErrorDetails([]);
    setFileError(undefined);

    try {
      const result = await importMutation.mutateAsync({
        file,
        expectedYear: parsedYear,
        overwriteManual: overwrite,
      });
      setImportResult(result);
      setConfirmOpen(false);
      setFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      notify({
        title: "Календарь импортирован",
        description: `${result.year}: создано ${result.created}, обновлено ${result.updated}, удалено ${result.deleted}`,
        tone: "success",
      });
      onImported?.(result);
    } catch (caught) {
      setConfirmOpen(false);
      const described = describeImportError(caught);
      setError(described.message);
      setErrorDetails(described.details);
      notify({
        title: "Не удалось импортировать XML",
        description: described.message,
        tone: "error",
      });
    }
  };

  const handleImportClick = () => {
    if (!file) return;
    if (overwriteManual) {
      setConfirmOpen(true);
      return;
    }
    void runImport(false);
  };

  const displayedImportedAt = importResult?.imported_at ?? meta?.imported_at;
  const rows = [
    { label: "Создано", value: importResult ? importResult.created : "—" },
    { label: "Обновлено", value: importResult ? importResult.updated : "—" },
    { label: "Удалено", value: importResult ? importResult.deleted : "—" },
    {
      label: "Пропущено ручных правок",
      value: importResult ? importResult.skipped_manual : "—",
    },
  ];
  const skippedCount = importResult?.skipped_manual ?? 0;
  const skippedDates = importResult?.skipped_manual_dates ?? [];
  const infoFromImport = Boolean(importResult && skippedCount > 0);
  const infoCount = infoFromImport ? skippedCount : manualCount;
  const infoDates = infoFromImport
    ? skippedDates
    : manualDays.map((day) => day.day_date);
  const expectedYearNumber = Number(expectedYear);
  const yearMatches =
    expectedYear.trim() !== "" &&
    Number.isInteger(expectedYearNumber) &&
    expectedYearNumber === year;
  const lastImportMeta =
    meta || importResult
      ? `${formatImportedAt(displayedImportedAt)} · редакция ${importResult?.xml_date ?? meta?.xml_date ?? "—"}`
      : "Импорт ещё не выполнялся";

  const manualNote =
    manualCount === 0
      ? "Ручных правок за год нет"
      : `Опасное действие: ${manualCount} ${pluralize(manualCount, [
          "ручная правка будет удалена",
          "ручные правки будут удалены",
          "ручных правок будут удалены",
        ])}`;

  return (
    <>
      <section
        aria-label="Загрузка XML"
        className="scrollbar-subtle block h-full max-h-full min-h-0 w-full max-w-[506px] overflow-y-auto overscroll-contain rounded-card border border-line bg-surface px-6 pt-5"
      >
        <h2 className="text-[18px] leading-[22px] font-bold text-ink">Загрузка XML</h2>
        <p className="mt-1 text-[11.5px] leading-[14px] text-muted">
          Официальный производственный календарь РФ
        </p>

        <input
          ref={fileInputRef}
          type="file"
          accept=".xml,text/xml,application/xml"
          aria-label="Файл XML"
          className="sr-only"
          onChange={(event) => {
            pickFile(event.target.files?.item(0));
            event.target.value = "";
          }}
        />

        <div
          role="button"
          tabIndex={0}
          aria-label="Выбрать XML-файл или перетащить его сюда"
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={handleDropZoneKeyDown}
          onDragEnter={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
              return;
            }
            setIsDragging(false);
          }}
          onDrop={handleDrop}
          className={`relative mt-[14px] flex min-h-[140px] w-full shrink-0 cursor-pointer flex-col items-center justify-center rounded-[12px] border bg-surface-soft px-4 py-4 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
            isDragging ? "border-accent" : "border-[#D9D5C8]"
          }`}
        >
          <Upload aria-hidden size={28} strokeWidth={1.5} className="text-muted" />
          <p className="mt-3 max-w-full truncate text-[13px] leading-[16px] font-semibold text-ink">
            {file ? file.name : "Перетащите XML-файл"}
          </p>
          <p className="mt-[6px] text-[11px] leading-[14px] text-muted">
            {file
              ? `${formatFileSize(file.size)} · нажмите, чтобы заменить`
              : "или выберите файл"}
          </p>
          <p className="mt-3.5 text-[10px] leading-[13px] text-faint">.xml · до 1 МБ</p>
          {fileError ? (
            <p
              role="alert"
              className="absolute top-full right-0 left-0 mt-1 text-left text-[11px] leading-[14px] text-danger"
            >
              {fileError}
            </p>
          ) : null}
        </div>

        <div className="mt-5 flex flex-wrap items-start gap-x-3.5 gap-y-2">
          <div className="w-[210px] max-w-full shrink-0">
            <Input
              id="calendar-import-expected-year"
              label="Ожидаемый год"
              labelClassName="text-[11.5px] leading-[14px] font-semibold text-muted"
              type="text"
              inputMode="numeric"
              maxLength={4}
              value={expectedYear}
              onChange={(event) => {
                setExpectedYear(event.target.value.replace(/\D/g, "").slice(0, 4));
                setError(undefined);
                setErrorDetails([]);
              }}
              className="text-[13px]"
            />
          </div>

          {expectedYear.trim() !== "" ? (
            <span
              className={`mt-[30px] inline-flex h-6 w-[92px] items-center justify-center rounded-[12px] text-[10px] leading-[13px] font-semibold ${
                yearMatches
                  ? "bg-accent-soft text-ink"
                  : "bg-surface-muted text-muted"
              }`}
            >
              {yearMatches ? "Совпадает" : "Другой год"}
            </span>
          ) : null}
        </div>

        <label className="mt-4 flex cursor-pointer items-start gap-[10px]">
          <span className="relative mt-0.5 block h-5 w-5 shrink-0">
            <input
              type="checkbox"
              checked={overwriteManual}
              onChange={(event) => setOverwriteManual(event.target.checked)}
              className="peer sr-only"
            />
            <span
              aria-hidden
              className={`flex h-5 w-5 items-center justify-center rounded-[4px] border transition-colors ${
                overwriteManual
                  ? "border-accent bg-accent"
                  : "border-disabled bg-surface peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent"
              }`}
            >
              {overwriteManual ? (
                <Check aria-hidden size={14} strokeWidth={2.2} className="text-ink" />
              ) : null}
            </span>
          </span>
          <span className="-mt-0.5 min-w-0">
            <span className="block text-[12.5px] leading-[15px] font-medium text-ink">
              Перезаписать ручные правки
            </span>
            <span className="mt-[5px] block text-[10.5px] leading-[13px] text-muted">
              {manualNote}
            </span>
          </span>
        </label>

        <div className="mt-6 border-t border-line" />

        <h3 className="mt-4 text-[14px] leading-[17px] font-bold text-ink">
          Последний импорт
        </h3>
        {meta || importResult ? (
          <p className="mt-[5px] text-[10px] leading-[12px] text-faint">
            {lastImportMeta}
          </p>
        ) : null}

        {importResult ? (
          <div className="mt-4 flex flex-col">
            {rows.map((row) => (
              <div
                key={row.label}
                className="flex h-7 items-center justify-between gap-3 text-[12px] leading-[15px]"
              >
                <span className="text-ink-soft">{row.label}</span>
                <span className="w-[102px] shrink-0 text-right font-semibold text-ink">
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-3 flex items-start gap-2.5 rounded-[10px] border border-dashed border-line bg-surface-soft px-3.5 py-3">
            <Info
              aria-hidden
              size={16}
              strokeWidth={1.6}
              className="mt-0.5 shrink-0 text-muted"
            />
            <div className="min-w-0">
              <p className="text-[11.5px] leading-[14px] font-semibold text-ink">
                {meta
                  ? "Детальная статистика доступна после импорта"
                  : "Календарь ещё не импортировался"}
              </p>
              <p className="mt-1 text-[10.5px] leading-[13px] text-muted">
                {meta
                  ? `В календаре: ${days.length} ${pluralize(days.length, [
                      "день",
                      "дня",
                      "дней",
                    ])} · ${manualCount} ${pluralize(manualCount, [
                      "ручная правка",
                      "ручные правки",
                      "ручных правок",
                    ])}. Счётчики созданных, обновлённых и удалённых дней появятся после загрузки XML.`
                  : "Загрузите XML-файл — здесь появятся дата импорта, редакция и статистика по созданным, обновлённым и удалённым дням."}
              </p>
            </div>
          </div>
        )}

        {infoCount > 0 ? (
          <div className="relative mt-1 flex min-h-16 items-start gap-2.5 rounded-[10px] border border-accent-border bg-accent-soft py-3 pr-[108px] pl-3.5">
            <Info aria-hidden size={16} strokeWidth={1.6} className="mt-0.5 shrink-0 text-ink" />
            <div className="min-w-0">
              <p className="text-[11.5px] leading-[14px] font-semibold text-ink">
                {infoCount}{" "}
                {pluralize(infoCount, [
                  "ручная правка сохранена",
                  "ручные правки сохранены",
                  "ручных правок сохранено",
                ])}
              </p>
              <p className="mt-1 text-[10.5px] leading-[13px] text-ink-soft">
                {infoFromImport
                  ? "Импорт не перезаписал дни, изменённые вручную"
                  : "Импорт не перезапишет дни, изменённые вручную"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSkippedOpen(true)}
              className="absolute top-3 right-3.5 text-[11px] leading-[13px] font-semibold text-ink hover:underline"
            >
              Показать правки
            </button>
          </div>
        ) : null}

        <div className="sticky bottom-0 -mx-6 mt-5 border-t border-line-soft bg-surface px-6 pt-4 pb-5">
          {error ? (
            <div
              role="alert"
              className="mb-3 rounded-[10px] border border-danger-border bg-danger-soft px-3 py-2 text-[11px] leading-[15px] text-danger"
            >
              <p>{error}</p>
              {errorDetails.length > 1 ? (
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {errorDetails.slice(0, 8).map((detail, index) => (
                    <li key={`${detail}-${index}`}>{detail}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          <Button
            fullWidth
            onClick={handleImportClick}
            disabled={!file || importMutation.isPending}
            className="h-11 text-[13px]"
          >
            {importMutation.isPending ? "Импортируем…" : "Импортировать"}
          </Button>

          <p className="mt-2.5 text-[10px] leading-[12px] text-faint">
            Год в файле должен совпадать с ожидаемым
          </p>
        </div>
      </section>

      <ConfirmModal
        open={confirmOpen}
        title="Перезаписать ручные правки?"
        description={`При импорте будут перезаписаны ручные правки за ${year} год (${manualCount}). Это действие нельзя отменить.`}
        confirmLabel="Перезаписать и импортировать"
        isLoading={importMutation.isPending}
        onConfirm={() => void runImport(true)}
        onCancel={() => setConfirmOpen(false)}
      />

      <Modal
        open={skippedOpen}
        title={infoFromImport ? "Сохранённые ручные правки" : "Ручные правки года"}
        description={
          infoFromImport
            ? `Импорт за ${year} год не перезаписал ${infoCount} ${pluralize(infoCount, [
                "день",
                "дня",
                "дней",
              ])}`
            : `${infoCount} ${pluralize(infoCount, ["день", "дня", "дней"])} защищены от перезаписи при импорте`
        }
        onClose={() => setSkippedOpen(false)}
        footer={
          <Button variant="secondary" onClick={() => setSkippedOpen(false)}>
            Закрыть
          </Button>
        }
      >
        {infoDates.length === 0 ? (
          <p className="py-4 text-[12.5px] text-muted">Список дат пуст.</p>
        ) : (
          <ul className="divide-y divide-line-soft py-1">
            {infoDates.map((date) => {
              const day = sortedDays.find((item) => item.day_date === date);
              return (
                <li
                  key={date}
                  className="flex items-center justify-between gap-3 py-2.5 text-[12.5px]"
                >
                  <span className="font-semibold text-ink">{formatDateRu(date)}</span>
                  <span className="truncate text-ink-soft">
                    {day?.title ?? day?.note ?? "Ручная правка"}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Modal>
    </>
  );
}
