type ImportDetailsNoticeProps = {
  ignoredColumns: readonly string[];
  departments: readonly string[];
  departmentsLabel: string;
  positions: readonly string[];
  positionsLabel: string;
};

/**
 * Дополнительные сведения предпросмотра/итога импорта (A3): лишние колонки
 * файла и новые или созданные подразделения и должности.
 */
export function ImportDetailsNotice({
  ignoredColumns,
  departments,
  departmentsLabel,
  positions,
  positionsLabel,
}: ImportDetailsNoticeProps) {
  const hasIgnored = ignoredColumns.length > 0;
  const hasDepartments = departments.length > 0;
  const hasPositions = positions.length > 0;

  if (!hasIgnored && !hasDepartments && !hasPositions) {
    return null;
  }

  return (
    <ul className="mt-4 flex shrink-0 flex-col gap-1.5 rounded-control border border-line bg-surface-soft px-4 py-3 text-[11.5px] leading-[15px] text-ink-soft">
      {hasIgnored ? (
        <li>
          Лишние колонки проигнорированы:{" "}
          <span className="font-semibold text-ink">{ignoredColumns.join(", ")}</span>
        </li>
      ) : null}
      {hasDepartments ? (
        <li>
          {departmentsLabel}:{" "}
          <span className="font-semibold text-ink">{departments.join(", ")}</span>
        </li>
      ) : null}
      {hasPositions ? (
        <li>
          {positionsLabel}: <span className="font-semibold text-ink">{positions.join(", ")}</span>
        </li>
      ) : null}
    </ul>
  );
}
