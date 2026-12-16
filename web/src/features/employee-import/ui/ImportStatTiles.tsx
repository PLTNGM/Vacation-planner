import { cn } from "@/shared/lib/cn";

import type { ImportPreview } from "@/mocks/employee-import";

type ImportStatTilesProps = {
  preview: ImportPreview;
};

/**
 * Сводка предпросмотра (A3): всего строк, новые, обновляемые и строки с ошибками.
 * Размер плитки повторяет макет — `228 × 69`, подпись стоит в строку со значением.
 */
export function ImportStatTiles({ preview }: ImportStatTilesProps) {
  const tiles = [
    {
      label: "Всего строк",
      value: preview.totalRows,
      caption: "в файле",
      tone: "neutral" as const,
    },
    {
      label: "Новые",
      value: preview.newRows,
      caption: "будут созданы",
      tone: "neutral" as const,
    },
    {
      label: "Обновление",
      value: preview.updatedRows,
      caption: "совпали по табельному",
      tone: "neutral" as const,
    },
    {
      label: "Ошибки",
      value: preview.errorRows,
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
