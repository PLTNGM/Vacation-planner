import { importedRows } from "../lib/import-preview";

import { formatNumber } from "@/shared/lib/format";

import type { ImportPreview } from "@/mocks/employee-import";

type ImportSummaryCardProps = {
  preview: ImportPreview;
};

/**
 * Карточка «К импорту» (A3): итоговые цифры и доля строк, которые попадут
 * в запись. Импорт нельзя отменить после подтверждения.
 */
export function ImportSummaryCard({ preview }: ImportSummaryCardProps) {
  const rows = [
    { label: "Будет создано", value: preview.newRows },
    { label: "Будет обновлено", value: preview.updatedRows },
    { label: "Пропущено", value: preview.errorRows },
  ];

  const processed = importedRows(preview);
  const percent = preview.totalRows === 0 ? 0 : (processed / preview.totalRows) * 100;

  return (
    <section className="h-[256px] shrink-0 rounded-card border border-line bg-surface px-6 pt-5">
      <h2 className="text-[16px] font-bold leading-[19px] text-ink">К импорту</h2>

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
        Будет обработано {processed} из {preview.totalRows} строк
      </p>

      <div className="mt-[14px] h-1.5 overflow-hidden rounded-dot bg-line-muted">
        <div
          className="h-full rounded-dot bg-ink"
          style={{ width: `${percent.toFixed(2)}%` }}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={preview.totalRows}
          aria-valuenow={processed}
          aria-label="Доля строк, которые попадут в импорт"
        />
      </div>

      <p className="mt-4 text-[10px] leading-[12px] text-faint">
        Импорт нельзя отменить после подтверждения
      </p>
    </section>
  );
}
