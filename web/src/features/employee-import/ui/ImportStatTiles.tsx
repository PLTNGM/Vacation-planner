import type { EmployeeImportModeStats } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";

type ImportStatTilesProps = {
  totalRows: number;
  stats: EmployeeImportModeStats;
};

/**
 * Сводка предпросмотра (A3) для выбранного режима: всего строк, новые,
 * обновляемые и строки с ошибками. Размер плитки повторяет макет — `228 × 69`.
 */
export function ImportStatTiles({ totalRows, stats }: ImportStatTilesProps) {
  const tiles = [
    {
      label: "Всего строк",
      value: totalRows,
      caption: "в файле",
      tone: "neutral" as const,
    },
    {
      label: "Новые",
      value: stats.create,
      caption: "будут созданы",
      tone: "neutral" as const,
    },
    {
      label: "Обновление",
      value: stats.update,
      caption: "есть отличия",
      tone: "neutral" as const,
    },
    {
      label: "Ошибки",
      value: stats.error,
      caption: "не попадут в импорт",
      tone: "accent" as const,
    },
  ];

  return (
    <dl className="grid shrink-0 grid-cols-2 gap-4 xl:grid-cols-4">
      {tiles.map((tile) => {
        const accent = tile.tone === "accent";

        return (
          <div
            key={tile.label}
            className={cn(
              "h-[69px] rounded-button border px-3.5 pt-3",
              accent ? "border-accent-border bg-accent-soft" : "border-line bg-surface-soft",
            )}
          >
            <dt
              className={cn(
                "text-[11px] leading-[13px] font-semibold",
                accent ? "text-ink" : "text-muted",
              )}
            >
              {tile.label}
            </dt>
            <dd className="mt-[5px] flex items-baseline gap-2">
              <span className="text-kpi font-bold leading-[31px] text-ink">{tile.value}</span>
              <span
                className={cn(
                  "text-[10px] leading-[12px] font-normal",
                  accent ? "text-ink-soft" : "text-faint",
                )}
              >
                {tile.caption}
              </span>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
