import { Download } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { useToast } from "@/app/providers/useToast";
import {
  downloadImportTemplate,
  ImportErrorsTable,
  ImportFileCard,
  ImportModeCard,
  ImportNextCard,
  importedRows,
  ImportStatTiles,
  ImportStepper,
  ImportSummaryCard,
  type ImportStep,
} from "@/features/employee-import";
import {
  mockImportModes,
  mockImportPreview,
  type ImportMode,
  type ImportPreview,
} from "@/mocks/employee-import";
import { formatNumber, pluralize } from "@/shared/lib/format";
import { Button } from "@/shared/ui";

/**
 * A3 · Массовый импорт сотрудников (`/admin/employees/import`).
 * Макет FigCraft: шаги «файл → проверка → импорт», карточка ошибок 1010 px
 * и правая колонка 506 px — файл, режим импорта, итог. Запись — только
 * после подтверждения, строки с ошибками в импорт не попадают.
 */
export function EmployeeImportPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [preview, setPreview] = useState<ImportPreview>(mockImportPreview);
  const [mode, setMode] = useState<ImportMode>("merge");

  const processed = importedRows(preview);

  const steps: ImportStep[] = [
    { title: "Файл", description: preview.fileName },
    {
      title: "Проверка",
      description: `${preview.totalRows} ${pluralize(preview.totalRows, ["строка", "строки", "строк"])} · ${preview.errorRows} ${pluralize(preview.errorRows, ["ошибка", "ошибки", "ошибок"])}`,
    },
    { title: "Импорт", description: "Подтверждение и протокол" },
  ];

  const onFileSelected = (file: File) => {
    const sizeKb = Math.max(1, Math.round(file.size / 1024));

    setPreview((current) => ({
      ...current,
      fileName: file.name,
      fileMeta: `${current.totalRows} строк · ${sizeKb} КБ`,
    }));

    notify({
      title: "Файл проверен",
      description: `${file.name} · ${sizeKb} КБ · ошибок ${preview.errorRows}`,
      tone: "success",
    });
  };

  const onImport = () => {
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
            Сотрудники · загрузка из Excel/CSV · шаг 2 из 3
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

          <Button onClick={onImport} disabled={processed === 0}>
            Импортировать {formatNumber(processed)}
          </Button>
        </div>
      </header>

      <div className="mt-5 shrink-0">
        <ImportStepper steps={steps} current={1} />
      </div>

      <div className="mt-6 grid min-h-0 flex-1 gap-4 xl:grid-cols-[minmax(0,1010px)_506px] xl:gap-5">
        <section className="flex min-h-0 min-w-0 flex-col rounded-card border border-line bg-surface">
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
        </section>

        <div className="flex flex-col justify-between gap-2">
          <ImportFileCard
            fileName={preview.fileName}
            fileMeta={preview.fileMeta}
            onFileSelected={onFileSelected}
          />

          <ImportModeCard options={mockImportModes} value={mode} onChange={setMode} />

          <ImportSummaryCard preview={preview} />
        </div>
      </div>
    </div>
  );
}
