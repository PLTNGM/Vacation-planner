import { Download, FileSpreadsheet } from "lucide-react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { useToast } from "@/app/providers/useToast";
import {
  defaultImportModes,
  describeImportConfirmError,
  describeImportPreviewError,
  downloadEmployeeImportProtocol,
  downloadEmployeeImportTemplate,
  formatImportFileMeta,
  IMPORT_TEMPLATE_NAME,
  ImportDetailsNotice,
  ImportErrorsTable,
  ImportFileCard,
  ImportModeCard,
  ImportNextCard,
  importedRows,
  ImportResultPanel,
  ImportStatTiles,
  ImportStepper,
  ImportSummaryCard,
  mapConfirmResult,
  mapImportDetailResult,
  mapImportPreview,
  resolveConflictImportId,
  saveBlob,
  statsForMode,
  useConfirmEmployeeImportMutation,
  useEmployeeImportDetailQuery,
  usePreviewEmployeeImportMutation,
  type ImportMode,
  type ImportPreview,
  type ImportResult,
  type ImportStep,
} from "@/features/employee-import";
import { isApiError } from "@/shared/api/errors";
import { formatNumber, pluralize } from "@/shared/lib/format";
import { Button } from "@/shared/ui";

const MAX_IMPORT_FILE_SIZE = 5 * 1024 * 1024;
const ALLOWED_IMPORT_EXTENSION = /\.(xlsx|csv)$/i;

function parseImportId(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : null;
}

/**
 * A3 · Массовый импорт сотрудников (`/admin/employees/import`).
 * Макет FigCraft: шаги «файл → проверка → импорт», карточка ошибок 1010 px
 * и правая колонка 506 px — файл, режим импорта, итог. Запись — только
 * после подтверждения, строки с ошибками в импорт не попадают.
 */
export function EmployeeImportPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const importIdParam = parseImportId(searchParams.get("import_id"));

  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [mode, setMode] = useState<ImportMode>("merge");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<{
    message: string;
    importId: number | null;
  } | null>(null);
  const [pendingFileName, setPendingFileName] = useState<string | null>(null);
  const [isDownloadingTemplate, setIsDownloadingTemplate] = useState(false);
  const [isDownloadingProtocol, setIsDownloadingProtocol] = useState(false);

  const previewMutation = usePreviewEmployeeImportMutation();
  const confirmMutation = useConfirmEmployeeImportMutation();
  const detailQuery = useEmployeeImportDetailQuery(importIdParam);

  const detailResult =
    importIdParam !== null && detailQuery.data ? mapImportDetailResult(detailQuery.data) : null;
  const activeResult = result ?? detailResult;
  const detailError =
    importIdParam !== null && detailQuery.isError
      ? isApiError(detailQuery.error)
        ? detailQuery.error.message
        : "Не удалось загрузить данные импорта."
      : null;
  const shownPreviewError = previewError ?? detailError;

  const stats = preview && !activeResult ? statsForMode(preview, mode) : null;
  const processed = stats ? importedRows(stats) : 0;
  const protocolImportId = activeResult?.importId ?? confirmError?.importId ?? null;
  const protocolAvailable = activeResult !== null || confirmError?.importId != null;

  const activeFileName = pendingFileName ?? preview?.fileName ?? activeResult?.fileName;
  const activeFileMeta = preview
    ? formatImportFileMeta(preview.totalRows, preview.fileSize)
    : activeResult
      ? formatImportFileMeta(activeResult.totalRows, activeResult.fileSize)
      : undefined;

  const currentStep = activeResult ? 2 : preview ? 1 : 0;
  const steps: ImportStep[] = [
    { title: "Файл", description: activeFileName ?? "Ожидает выбора файла" },
    {
      title: "Проверка",
      description: preview
        ? `${preview.totalRows} ${pluralize(preview.totalRows, ["строка", "строки", "строк"])} · ${preview.errorRows} ${pluralize(preview.errorRows, ["ошибка", "ошибки", "ошибок"])}`
        : activeResult
          ? `${activeResult.totalRows} ${pluralize(activeResult.totalRows, ["строка", "строки", "строк"])} · ${activeResult.errorRows} ${pluralize(activeResult.errorRows, ["ошибка", "ошибки", "ошибок"])}`
          : "Ожидает загрузки файла",
    },
    { title: "Импорт", description: "Подтверждение и протокол" },
  ];

  const onFileSelected = async (file: File) => {
    if (!ALLOWED_IMPORT_EXTENSION.test(file.name)) {
      notify({
        title: "Неподдерживаемый формат файла",
        description: "Выберите файл .xlsx или .csv",
        tone: "error",
      });
      return;
    }
    if (file.size > MAX_IMPORT_FILE_SIZE) {
      notify({
        title: "Файл слишком большой",
        description: "Максимальный размер файла — 5 МБ",
        tone: "error",
      });
      return;
    }

    if (searchParams.has("import_id")) {
      setSearchParams({}, { replace: true });
    }
    setPreview(null);
    setResult(null);
    setPreviewError(null);
    setConfirmError(null);
    setPendingFileName(file.name);

    try {
      const response = await previewMutation.mutateAsync(file);
      setPreview(mapImportPreview(response));
      const sizeKb = Math.max(1, Math.ceil(file.size / 1024));
      notify({
        title: "Файл проверен",
        description: `${response.file_name} · ${sizeKb} КБ · ошибок ${response.error_rows}`,
        tone: "success",
      });
    } catch (caught) {
      const message = describeImportPreviewError(caught);
      setPreviewError(message);
      notify({
        title: "Не удалось проверить файл",
        description: message,
        tone: "error",
      });
    } finally {
      setPendingFileName(null);
    }
  };

  const onImport = async () => {
    if (!preview || !stats || processed === 0) return;
    setConfirmError(null);

    try {
      const response = await confirmMutation.mutateAsync({
        import_id: preview.importId,
        mode,
      });
      setResult(mapConfirmResult(response, preview));
      notify({
        title: "Импорт выполнен",
        description: `Создано ${response.created}, обновлено ${response.updated}, без изменений ${response.unchanged}, пропущено ${response.skipped_by_mode}, ошибок ${response.error_rows}`,
        tone: "success",
      });
    } catch (caught) {
      const message = describeImportConfirmError(caught);
      const conflictImportId = resolveConflictImportId(caught);
      if (conflictImportId !== null) {
        setConfirmError({ message, importId: conflictImportId });
      } else if (isApiError(caught) && (caught.status === 404 || caught.status === 409)) {
        setConfirmError(null);
        setPreview(null);
        setPreviewError(message);
      } else {
        setConfirmError({ message, importId: null });
      }
      notify({
        title: "Не удалось выполнить импорт",
        description: message,
        tone: "error",
      });
    }
  };

  const onDownloadTemplate = async () => {
    setIsDownloadingTemplate(true);
    try {
      const file = await downloadEmployeeImportTemplate();
      saveBlob(file.blob, file.fileName ?? IMPORT_TEMPLATE_NAME);
      notify({
        title: "Шаблон скачан",
        description: "Заполните файл и загрузите его снова",
        tone: "success",
      });
    } catch (caught) {
      notify({
        title: "Не удалось скачать шаблон",
        description: isApiError(caught) ? caught.message : "Попробуйте ещё раз",
        tone: "error",
      });
    } finally {
      setIsDownloadingTemplate(false);
    }
  };

  const onDownloadProtocol = async () => {
    if (protocolImportId === null) {
      notify({
        title: "Протокол появится после импорта",
        description: "Скачивание станет доступно, когда импорт будет подтверждён",
        tone: "info",
      });
      return;
    }

    setIsDownloadingProtocol(true);
    try {
      const file = await downloadEmployeeImportProtocol(protocolImportId);
      saveBlob(
        file.blob,
        file.fileName ?? `employee-import-protocol-${protocolImportId}.csv`,
      );
      notify({
        title: "Протокол скачан",
        description: `Импорт #${protocolImportId}`,
        tone: "success",
      });
    } catch (caught) {
      notify({
        title: "Не удалось скачать протокол",
        description: isApiError(caught) ? caught.message : "Попробуйте ещё раз",
        tone: "error",
      });
    } finally {
      setIsDownloadingProtocol(false);
    }
  };

  const onFixRow = (row: { row: number; problem: string }) => {
    notify({
      title: `Строка ${row.row}: ${row.problem}`,
      description: "Исправьте значение в файле и загрузите его снова",
      tone: "info",
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">Импорт сотрудников</h1>
          <p className="mt-2 text-body text-muted">
            Сотрудники · загрузка из Excel/CSV · шаг {currentStep + 1} из 3
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              void onDownloadTemplate();
            }}
            disabled={isDownloadingTemplate}
          >
            <Download aria-hidden size={16} strokeWidth={1.5} />
            {isDownloadingTemplate ? "Скачиваем шаблон…" : "Скачать шаблон"}
          </Button>

          {activeResult ? (
            <Button onClick={() => navigate("/admin/employees")}>К списку сотрудников</Button>
          ) : (
            <Button
              onClick={() => {
                void onImport();
              }}
              disabled={
                !preview ||
                !stats ||
                processed === 0 ||
                confirmMutation.isPending ||
                confirmError?.importId != null
              }
            >
              {confirmMutation.isPending
                ? "Импортируем…"
                : preview
                  ? `Импортировать ${formatNumber(processed)}`
                  : "Импортировать"}
            </Button>
          )}
        </div>
      </header>

      <div className="mt-4 shrink-0">
        <ImportStepper steps={steps} current={currentStep} />
      </div>

      <div className="mt-4 grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1010px)_minmax(340px,506px)] xl:gap-5">
        <section className="flex min-h-0 min-w-0 flex-col rounded-card border border-line bg-surface">
          {activeResult ? (
            <ImportResultPanel
              result={activeResult}
              isDownloadingProtocol={isDownloadingProtocol}
              onDownloadProtocol={() => {
                void onDownloadProtocol();
              }}
            />
          ) : preview && stats ? (
            <>
              <div className="scrollbar-subtle flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pt-6">
                <ImportStatTiles totalRows={preview.totalRows} stats={stats} />

                <ImportDetailsNotice
                  ignoredColumns={preview.ignoredColumns}
                  departments={preview.newDepartments}
                  departmentsLabel="Будут созданы подразделения"
                  positions={preview.newPositions}
                  positionsLabel="Будут созданы должности"
                />

                {confirmError ? (
                  <div
                    role="alert"
                    className="mt-4 shrink-0 rounded-control border border-danger-border bg-danger-soft px-3.5 py-2.5 text-[11.5px] leading-[15px] text-danger"
                  >
                    {confirmError.message}
                  </div>
                ) : null}

                <ImportErrorsTable
                  rows={preview.errors}
                  totalErrorRows={preview.errorRows}
                  truncated={preview.errorsTruncated}
                  onFix={onFixRow}
                />
              </div>

              <ImportNextCard
                created={stats.create}
                updated={stats.update}
                unchanged={stats.unchanged}
                skippedByMode={stats.skip_by_mode}
                errorRows={stats.error}
                protocolAvailable={protocolAvailable}
                isDownloadingProtocol={isDownloadingProtocol}
                onDownloadProtocol={() => {
                  void onDownloadProtocol();
                }}
              />
            </>
          ) : previewMutation.isPending ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 py-10 text-center">
              <span
                aria-hidden
                className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-surface-soft text-muted"
              >
                <FileSpreadsheet size={22} strokeWidth={1.5} />
              </span>
              <h2 className="mt-4 text-[16px] leading-[20px] font-bold text-ink">
                Проверяем файл…
              </h2>
              <p className="mt-1.5 max-w-[420px] text-[12px] leading-[17px] text-muted">
                {pendingFileName
                  ? `${pendingFileName} — разбираем строки и проверяем колонки.`
                  : "Разбираем строки и проверяем колонки."}
              </p>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 py-10 text-center">
              <span
                aria-hidden
                className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-surface-soft text-muted"
              >
                <FileSpreadsheet size={22} strokeWidth={1.5} />
              </span>
              <h2 className="mt-4 text-[16px] leading-[20px] font-bold text-ink">
                Файл ещё не выбран
              </h2>
              <p className="mt-1.5 max-w-[420px] text-[12px] leading-[17px] text-muted">
                Выберите файл .xlsx или .csv в карточке «Файл» справа — после
                загрузки здесь появятся итоги проверки и список ошибок.
              </p>
              {shownPreviewError ? (
                <p
                  role="alert"
                  className="mt-4 max-w-[420px] rounded-control border border-danger-border bg-danger-soft px-3.5 py-2.5 text-[11.5px] leading-[15px] text-danger"
                >
                  {shownPreviewError}
                </p>
              ) : null}
            </div>
          )}
        </section>

        <div className="flex min-h-0 flex-col gap-2">
          <ImportFileCard
            fileName={activeFileName}
            fileMeta={activeFileMeta}
            isLoading={previewMutation.isPending}
            onFileSelected={(file) => {
              void onFileSelected(file);
            }}
          />

          <ImportModeCard
            options={defaultImportModes}
            value={mode}
            onChange={setMode}
            disabled={activeResult !== null}
          />

          <ImportSummaryCard preview={preview} mode={mode} result={activeResult} />
        </div>
      </div>
    </div>
  );
}
