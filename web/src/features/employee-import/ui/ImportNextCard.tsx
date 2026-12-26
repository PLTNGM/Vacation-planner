import { Download } from "lucide-react";

import { formatNumber, pluralize } from "@/shared/lib/format";

type ImportNextCardProps = {
  created: number;
  updated: number;
  unchanged: number;
  skippedByMode: number;
  errorRows: number;
  protocolAvailable: boolean;
  isDownloadingProtocol: boolean;
  onDownloadProtocol: () => void;
};

/**
 * Блок «После подтверждения» (A3): что произойдёт со строками файла
 * и где взять протокол импорта. Живёт внизу карточки «Строки с ошибками».
 */
export function ImportNextCard({
  created,
  updated,
  unchanged,
  skippedByMode,
  errorRows,
  protocolAvailable,
  isDownloadingProtocol,
  onDownloadProtocol,
}: ImportNextCardProps) {
  const employees = pluralize(created, ["сотрудника", "сотрудников", "сотрудников"]);
  const rows = pluralize(skippedByMode, ["строку", "строки", "строк"]);

  return (
    <section className="shrink-0 border-t border-line px-6 pt-5 pb-5">
      <h2 className="text-[14px] font-bold leading-[17px] text-ink">После подтверждения</h2>

      <p className="mt-[7px] text-[11.5px] leading-[14px] text-ink-soft">
        Система создаст {formatNumber(created)} {employees}, обновит {formatNumber(updated)},
        оставит без изменений {formatNumber(unchanged)} и пропустит {formatNumber(skippedByMode)}{" "}
        {rows} по режиму. Строк с ошибками: {formatNumber(errorRows)}.
      </p>

      <div className="mt-[22px] flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onDownloadProtocol}
          disabled={isDownloadingProtocol}
          className="inline-flex items-center gap-2 text-[11.5px] font-semibold leading-[14px] text-ink hover:underline disabled:cursor-wait disabled:opacity-70"
        >
          <Download aria-hidden size={16} strokeWidth={1.5} className="shrink-0" />
          {isDownloadingProtocol ? "Скачиваем протокол…" : "Скачать протокол (.csv)"}
        </button>

        <p className="text-[10.5px] leading-[13px] text-faint">
          {protocolAvailable
            ? "Протокол готов к скачиванию"
            : "Протокол станет доступен после импорта"}
        </p>
      </div>
    </section>
  );
}
