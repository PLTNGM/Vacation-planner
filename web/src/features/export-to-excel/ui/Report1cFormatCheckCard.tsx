import { AlertTriangle, CheckCircle2 } from "lucide-react";

import { cn } from "@/shared/lib/cn";
import { formatNumber, pluralize } from "@/shared/lib/format";
import { StatusChip } from "@/shared/ui";

import type { Report1cFormatCheck, Report1cFormatIssue } from "../model/report";

function groupIssuesByRow(issues: readonly Report1cFormatIssue[]) {
  const grouped = new Map<
    string,
    { rowKey: string; employeeName: string; fields: string[] }
  >();
  for (const issue of issues) {
    const existing = grouped.get(issue.rowKey);
    if (existing) {
      if (!existing.fields.includes(issue.fieldLabel)) existing.fields.push(issue.fieldLabel);
    } else {
      grouped.set(issue.rowKey, {
        rowKey: issue.rowKey,
        employeeName: issue.employeeName,
        fields: [issue.fieldLabel],
      });
    }
  }
  return Array.from(grouped.values());
}

type Report1cFormatCheckCardProps = {
  check: Report1cFormatCheck | null;
  isLoading?: boolean;
  isError?: boolean;
  errorMessage?: string | null;
  onRetry?: () => void;
};

/**
 * A10 · сверка данных с эталонным форматом 1С: ЗУП 3.1 (#111, #120).
 */
export function Report1cFormatCheckCard({
  check,
  isLoading = false,
  isError = false,
  errorMessage = null,
  onRetry,
}: Report1cFormatCheckCardProps) {
  if (isLoading) {
    return (
      <section
        aria-label="Сверка формата 1С: ЗУП 3.1"
        aria-busy="true"
        className="flex w-full shrink-0 flex-col rounded-card border border-line bg-surface px-6 py-4"
      >
        <h2 className="text-[16px] leading-[19px] font-bold text-ink">
          Сверка формата 1С: ЗУП 3.1
        </h2>
        <p
          role="status"
          aria-label="Загрузка сверки формата 1С"
          className="mt-1.5 text-[11px] leading-[14px] text-muted"
        >
          Проверяем формат данных…
        </p>
      </section>
    );
  }

  if (isError) {
    return (
      <section
        aria-label="Сверка формата 1С: ЗУП 3.1"
        className="flex w-full shrink-0 flex-col rounded-card border border-line bg-surface px-6 py-4"
      >
        <h2 className="text-[16px] leading-[19px] font-bold text-ink">
          Сверка формата 1С: ЗУП 3.1
        </h2>
        <div
          role="alert"
          className="mt-3 flex min-h-11 shrink-0 items-center justify-between gap-3 rounded-[10px] border border-danger-border bg-danger-soft px-3.5 py-2.5 text-[11.5px] leading-[15px] text-danger"
        >
          <span>
            Не удалось выполнить сверку формата 1С
            {errorMessage ? `: ${errorMessage}` : ""}
          </span>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="shrink-0 font-semibold underline"
            >
              Повторить
            </button>
          ) : null}
        </div>
      </section>
    );
  }

  if (!check) return null;

  const issueRows = groupIssuesByRow(check.issues);
  const shownIssues = issueRows.slice(0, 5);
  const hiddenIssuesCount = issueRows.length - shownIssues.length;

  return (
    <section
      aria-label="Сверка формата 1С: ЗУП 3.1"
      className="flex w-full shrink-0 flex-col rounded-card border border-line bg-surface px-6 py-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[16px] leading-[19px] font-bold text-ink">
            Сверка формата 1С: ЗУП 3.1
          </h2>
          <p className="mt-1.5 text-[11px] leading-[14px] text-muted">
            {check.columnsCount} колонок листа «График отпусков» + лист «Сводка» · строк к
            выгрузке: {formatNumber(check.rowsCount)}
          </p>
        </div>
        <StatusChip tone={check.isOk ? "dark" : "accentSoft"} size="default">
          {check.isOk ? "Формат соответствует шаблону" : `Замечаний: ${formatNumber(check.issuesCount)}`}
        </StatusChip>
      </div>

      <ul className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2.5 lg:grid-cols-2">
        {check.checks.map((item) => {
          const isWarning = item.status === "warning";
          return (
            <li key={item.id} className="flex min-w-0 items-start gap-2.5">
              {isWarning ? (
                <AlertTriangle
                  aria-hidden
                  size={15}
                  strokeWidth={1.8}
                  className="mt-0.5 shrink-0 text-accent-deep"
                />
              ) : (
                <CheckCircle2
                  aria-hidden
                  size={15}
                  strokeWidth={1.8}
                  className="mt-0.5 shrink-0 text-ink-soft"
                />
              )}
              <span className="min-w-0">
                <span
                  className={cn(
                    "block text-[11.5px] leading-[14px] font-semibold",
                    isWarning ? "text-ink" : "text-ink-soft",
                  )}
                >
                  {item.label}
                </span>
                <span
                  className={cn(
                    "mt-0.5 block text-[10.5px] leading-[13px]",
                    isWarning ? "text-accent-deep" : "text-muted",
                  )}
                >
                  {item.detail}
                </span>
              </span>
            </li>
          );
        })}
      </ul>

      {shownIssues.length > 0 ? (
        <div className="mt-3 rounded-[10px] border border-accent-border bg-accent-soft px-4 py-2.5 text-[11px] leading-[15px] text-ink">
          <p className="font-semibold">
            Заполните кадровые поля в карточках сотрудников — иначе в 1С они попадут пустыми:
          </p>
          <ul className="mt-1.5 space-y-0.5 text-ink-soft">
            {shownIssues.map((issue) => (
              <li key={issue.rowKey}>
                {issue.employeeName} — не заполнено: {issue.fields.join(", ")}
              </li>
            ))}
          </ul>
          {hiddenIssuesCount > 0 ? (
            <p className="mt-1.5 text-muted">
              И ещё {formatNumber(hiddenIssuesCount)}{" "}
              {pluralize(hiddenIssuesCount, ["строка", "строки", "строк"])}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
