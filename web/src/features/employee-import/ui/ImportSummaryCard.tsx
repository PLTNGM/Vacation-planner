import { formatNumber } from "@/shared/lib/format";

import { importedRows, statsForMode } from "../lib/import-preview";
import type { ImportMode, ImportPreview, ImportResult } from "../model/import-data";

type ImportSummaryCardProps = {
  preview: ImportPreview | null;
  mode: ImportMode;
  result: ImportResult | null;
};

/**
 * Карточка «К импорту» (A3): итоговые цифры и доля строк, которые попадут
 * в запись. Пока файл не выбран — показывает пустое состояние.
 */
export function ImportSummaryCard({ preview, mode, result }: ImportSummaryCardProps) {
  if (!preview && !result) {
    return (
      <section
        aria-label="К импорту"
        className="flex min-h-[236px] flex-1 shrink-0 flex-col rounded-card border border-line bg-surface px-6 pt-5 pb-4"
      >
        <h2 className="text-[16px] leading-[19px] font-bold text-ink">К импорту</h2>
        <div className="mt-5 flex min-h-[150px] flex-1 flex-col items-center justify-center rounded-control border border-dashed border-line bg-surface-soft px-5 text-center">
          <p className="text-[12px] leading-[16px] font-semibold text-ink-soft">
            Итоги появятся после выбора файла
          </p>
          <p className="mt-1.5 max-w-[260px] text-[10.5px] leading-[14px] text-muted">
            Загрузите .xlsx или .csv — здесь отобразятся новые, обновляемые и
            ошибочные строки.
          </p>
        </div>
      </section>
    );
  }

  const stats = preview ? statsForMode(preview, mode) : null;
  const rows = result
    ? [
        { label: "Создано", value: result.created },
        { label: "Обновлено", value: result.updated },
        { label: "Без изменений", value: result.unchanged },
        { label: "Пропущено", value: result.skipped },
        { label: "Ошибки", value: result.errorRows },
      ]
    : stats
      ? [
          { label: "Будет создано", value: stats.create },
          { label: "Будет обновлено", value: stats.update },
          { label: "Без изменений", value: stats.unchanged },
          { label: "Пропущено по режиму", value: stats.skip_by_mode },
          { label: "Ошибки", value: stats.error },
        ]
      : [];

  const processed = result
    ? result.created + result.updated + result.unchanged
    : stats
      ? importedRows(stats)
      : 0;
  const totalRows = result ? result.totalRows : (preview?.totalRows ?? 0);
  const percent = totalRows === 0 ? 0 : (processed / totalRows) * 100;
  const title = result ? "Итог импорта" : "К импорту";
  const footer = result
    ? result.status === "failed"
      ? "Импорт не выполнен — изменения не применены"
      : "Протокол импорта доступен для скачивания"
    : "Импорт нельзя отменить после подтверждения";

  return (
    <section
      aria-label={title}
      className="flex min-h-[236px] flex-1 shrink-0 flex-col rounded-card border border-line bg-surface px-6 pt-5 pb-4"
    >
      <h2 className="shrink-0 text-[16px] leading-[19px] font-bold text-ink">{title}</h2>

      <dl className="mt-[18px] flex flex-col gap-3">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-4">
            <dt className="text-micro text-ink-soft">{row.label}</dt>
            <dd className="text-micro font-semibold text-ink">{formatNumber(row.value)}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-4 h-px bg-line" />

      <p className="mt-[15px] text-[11.5px] font-medium leading-[14px] text-ink">
        {result ? "Обработано" : "Будет обработано"} {formatNumber(processed)} из{" "}
        {formatNumber(totalRows)} строк
      </p>

      <div className="mt-[14px] h-1.5 overflow-hidden rounded-dot bg-line-muted">
        <div
          className="h-full rounded-dot bg-ink"
          style={{ width: `${percent.toFixed(2)}%` }}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={totalRows}
          aria-valuenow={processed}
          aria-label="Доля строк, которые попадут в импорт"
        />
      </div>

      <p className="mt-auto pt-4 text-[10px] leading-[12px] text-faint">{footer}</p>
    </section>
  );
}
