import { useQueries } from "@tanstack/react-query";
import { useMemo } from "react";

import {
  listVacationRequestMessages,
  vacationRequestKeys,
} from "@/entities/vacation-request";
import type { VacationRequestMessageResponse } from "@/shared/api/types";

import { formatWorkflowTime } from "../model/format-workflow-time";

/** Лента сообщений по заявке (не чат): данные загружаются из GET /vacation-requests/{id}/messages. */
export function RequestMessageFeed({ requestIds }: { requestIds: readonly number[] }) {
  const uniqueIds = useMemo(
    () => Array.from(new Set(requestIds.filter((id) => Number.isInteger(id) && id >= 1))),
    [requestIds],
  );

  const queries = useQueries({
    queries: uniqueIds.map((requestId) => ({
      queryKey: [...vacationRequestKeys.detail(requestId), "messages"],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        listVacationRequestMessages(requestId, signal),
    })),
  });

  const messages = useMemo<VacationRequestMessageResponse[]>(() => {
    const merged: VacationRequestMessageResponse[] = [];
    for (const query of queries) {
      if (query.data) merged.push(...query.data);
    }
    return merged.sort((left, right) => {
      const timeDiff = left.created_at.localeCompare(right.created_at);
      if (timeDiff !== 0) return timeDiff;
      return left.id - right.id;
    });
  }, [queries]);

  if (messages.length === 0) return null;

  return (
    <section aria-label="Сообщения по заявке" className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <p className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
          Сообщения по заявке
        </p>
      </div>
      <ul className="mt-2 space-y-2">
        {messages.map((message) => (
          <li
            key={message.id}
            className="rounded-[8px] border border-line-soft bg-surface-soft px-2.5 py-2"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="min-w-0 truncate text-[11px] leading-[14px] font-semibold text-ink">
                {message.author_name}
              </span>
              <span className="shrink-0 text-[9.5px] leading-[12px] text-faint">
                {formatWorkflowTime(message.created_at)}
              </span>
            </div>
            {message.kind === "revision" ? (
              <span className="mt-1 inline-flex rounded-[8px] bg-[#FFF3D6] px-1.5 py-0.5 text-[9px] leading-[11px] font-semibold text-[#8A6D00]">
                Возврат на доработку
              </span>
            ) : null}
            <p className="mt-1 text-[11px] leading-[15px] whitespace-pre-wrap text-ink-soft">
              {message.text}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
