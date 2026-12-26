import { Download } from "lucide-react";

import { cn } from "@/shared/lib/cn";
import { formatNumber, pluralize } from "@/shared/lib/format";

import type { ImportResult } from "../model/import-data";
import { ImportDetailsNotice } from "./ImportDetailsNotice";

type ImportResultPanelProps = {
  result: ImportResult;
  isDownloadingProtocol: boolean;
  onDownloadProtocol: () => void;
};

/**
 * Итог подтверждённого или упавшего импорта (A3): счётчики строк, созданные
 * справочники и скачивание полного CSV-протокола.
 */
export function ImportResultPanel({
  result,
  isDownloadingProtocol,
  onDownloadProtocol,
}: ImportResultPanelProps) {
  const failed = result.status === "failed";
  const tiles = [
    { label: "Создано", value: result.created, caption: "сотрудников", accent: false },
    { label: "Обновлено", value: result.updated, caption: "карточек", accent: false },
    { label: "Без изменений", value: result.unchanged, caption: "строк", accent: false },
    {
      label: "Ошибки",
      value: result.errorRows,
      caption: "не применены",
      accent: true,
    },
  ];
  const skipped = pluralize(result.skipped, ["строка", "строки", "строк"]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pt-6 pb-5">
      <div className="min-w-0">
        <h2 className="text-[16px] leading-[19px] font-bold text-ink">
          {failed ? "Импорт не выполнен" : "Импорт завершён"}
        </h2>
        <p className="mt-1 truncate text-[11.5px] leading-[15px] text-muted">
          {result.fileName} · всего строк: {formatNumber(result.totalRows)} · пропущено по режиму:{" "}
          {formatNumber(result.skipped)} {skipped}
        </p>
      </div>

      {failed && result.errorMessage ? (
        <div
          role="alert"
          className="mt-4 rounded-control border border-danger-border bg-danger-soft px-3.5 py-2.5 text-[11.5px] leading-[15px] text-danger"
        >
          {result.errorMessage}
        </div>
      ) : null}

      <dl className="mt-5 grid shrink-0 grid-cols-2 gap-4 xl:grid-cols-4">
        {tiles.map((tile) => (
          <div
            key={tile.label}
            className={cn(
              "h-[69px] rounded-button border px-3.5 pt-3",
              tile.accent ? "border-accent-border bg-accent-soft" : "border-line bg-surface-soft",
            )}
          >
            <dt
              className={cn(
                "text-[11px] leading-[13px] font-semibold",
                tile.accent ? "text-ink" : "text-muted",
              )}
            >
              {tile.label}
            </dt>
            <dd className="mt-[5px] flex items-baseline gap-2">
              <span className="text-kpi font-bold leading-[31px] text-ink">{tile.value}</span>
              <span
                className={cn(
                  "text-[10px] leading-[12px] font-normal",
                  tile.accent ? "text-ink-soft" : "text-faint",
                )}
              >
                {tile.caption}
              </span>
            </dd>
          </div>
        ))}
      </dl>

      <ImportDetailsNotice
        ignoredColumns={result.ignoredColumns}
        departments={result.createdDepartments}
        departmentsLabel="Созданы подразделения"
        positions={result.createdPositions}
        positionsLabel="Созданы должности"
      />

      <section className="mt-auto shrink-0 border-t border-line pt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onDownloadProtocol}
            disabled={isDownloadingProtocol || !result.protocolAvailable}
            className="inline-flex items-center gap-2 text-[11.5px] font-semibold leading-[14px] text-ink hover:underline disabled:cursor-wait disabled:opacity-70"
          >
            <Download aria-hidden size={16} strokeWidth={1.5} className="shrink-0" />
            {isDownloadingProtocol ? "Скачиваем протокол…" : "Скачать протокол (.csv)"}
          </button>

          <p className="text-[10.5px] leading-[13px] text-faint">
            {result.protocolAvailable
              ? "Полный протокол всех строк импорта"
              : "Протокол для этой сессии недоступен"}
          </p>
        </div>
      </section>
    </div>
  );
}
