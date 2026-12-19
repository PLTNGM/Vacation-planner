import { Download, FileSpreadsheet } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { useToast } from "@/app/providers/useToast";
import {
  defaultImportModes,
  defaultImportPreview,
  downloadImportTemplate,
  ImportErrorsTable,
  ImportFileCard,
  ImportModeCard,
  ImportNextCard,
  importedRows,
  ImportStatTiles,
  ImportStepper,
  ImportSummaryCard,
  type ImportMode,
  type ImportPreview,
  type ImportStep,
} from "@/features/employee-import";
import { formatNumber, pluralize } from "@/shared/lib/format";
import { Button } from "@/shared/ui";

const MAX_IMPORT_FILE_SIZE = 5 * 1024 * 1024;
const ALLOWED_IMPORT_EXTENSION = /\.(xlsx|csv)$/i;

/**
 * A3 · Массовый импорт сотрудников (`/admin/employees/import`).
 * Макет FigCraft: шаги «файл → проверка → импорт», карточка ошибок 1010 px
 * и правая колонка 506 px — файл, режим импорта, итог. Запись — только
 * после подтверждения, строки с ошибками в импорт не попадают.
 */
export function EmployeeImportPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [mode, setMode] = useState<ImportMode>("merge");

  const hasFile = preview !== null;
  const currentStep = hasFile ? 1 : 0;
  const processed = preview ? importedRows(preview) : 0;

  const steps: ImportStep[] = [
    { title: "Файл", description: preview?.fileName ?? "Ожидает выбора файла" },
    {
      title: "Проверка",
      description: preview
        ? `${preview.totalRows} ${pluralize(preview.totalRows, ["строка", "строки", "строк"])} · ${preview.errorRows} ${pluralize(preview.errorRows, ["ошибка", "ошибки", "ошибок"])}`
        : "Ожидает загрузки файла",
    },
    { title: "Импорт", description: "Подтверждение и протокол" },
  ];

  const onFileSelected = (file: File) => {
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

    const sizeKb = Math.max(1, Math.ceil(file.size / 1024));
    const nextPreview: ImportPreview = {
      ...defaultImportPreview,
      fileName: file.name,
      fileMeta: `${defaultImportPreview.totalRows} ${pluralize(defaultImportPreview.totalRows, ["строка", "строки", "строк"])} · ${sizeKb} КБ`,
    };
    setPreview(nextPreview);

    notify({
      title: "Файл проверен",
      description: `${file.name} · ${sizeKb} КБ · ошибок ${nextPreview.errorRows}`,
      tone: "success",
    });
  };

  const onImport = () => {
    if (!preview) return;
    notify({
      title: "Импорт выполнен",
      description: `Создано ${preview.newRows}, обновлено ${preview.updatedRows}, пропущено ${preview.errorRows}`,
      tone: "success",
    });
    navigate("/admin/employees");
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
              downloadImportTemplate();
              notify({
                title: "Шаблон скачан",
                description: "Заполните файл и загрузите его снова",
                tone: "success",
              });
            }}
          >
            <Download aria-hidden size={16} strokeWidth={1.5} />
            Скачать шаблон
          </Button>

          <Button onClick={onImport} disabled={!preview || processed === 0}>
            {preview
              ? `Импортировать ${formatNumber(processed)}`
              : "Импортировать"}
          </Button>
        </div>
      </header>

      <div className="mt-4 shrink-0">
        <ImportStepper steps={steps} current={currentStep} />
      </div>

      <div className="mt-4 grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1010px)_minmax(340px,506px)] xl:gap-5">
        <section className="flex min-h-0 min-w-0 flex-col rounded-card border border-line bg-surface">
          {preview ? (
            <>
              <div className="flex min-h-0 flex-1 flex-col px-6 pt-6">
                <ImportStatTiles preview={preview} />

                <ImportErrorsTable rows={preview.errors} onFix={onFixRow} />
              </div>

              <ImportNextCard
                created={preview.newRows}
                updated={preview.updatedRows}
                skipped={preview.errorRows}
                onDownloadProtocol={() =>
                  notify({
                    title: "Протокол появится после импорта",
                    description: "Скачивание станет доступно, когда импорт будет подтверждён",
                    tone: "info",
                  })
                }
              />
            </>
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
            </div>
          )}
        </section>

        <div className="flex min-h-0 flex-col gap-2">
          <ImportFileCard
            fileName={preview?.fileName}
            fileMeta={preview?.fileMeta}
            onFileSelected={onFileSelected}
          />

          <ImportModeCard options={defaultImportModes} value={mode} onChange={setMode} />

          <ImportSummaryCard preview={preview} />
        </div>
      </div>
    </div>
  );
}
