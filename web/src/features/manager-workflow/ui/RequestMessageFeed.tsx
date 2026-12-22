import { useMemo } from "react";

import { formatWorkflowTime } from "../model/format-workflow-time";
import { MOCK_WORKFLOW_CONTRACT_NOTE } from "../model/mock-store";
import { useMockWorkflow } from "../model/use-mock-workflow";

/** Лента сообщений по заявке (не чат): автор, время, текст и пометка о будущем контракте. */
export function RequestMessageFeed({ requestIds }: { requestIds: readonly number[] }) {
  const workflow = useMockWorkflow();
  const messages = useMemo(() => {
    const uniqueIds = Array.from(new Set(requestIds));
    return uniqueIds
      .flatMap((requestId) => workflow.messagesByRequest[requestId] ?? [])
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  }, [requestIds, workflow.messagesByRequest]);

  if (messages.length === 0) return null;

  return (
    <section aria-label="Сообщения по заявке" className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <p className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
          Сообщения по заявке
        </p>
        <span className="rounded-[8px] bg-surface-muted px-1.5 py-0.5 text-[9px] leading-[11px] font-semibold text-muted">
          Демо · request_messages
        </span>
      </div>
      <p className="mt-1 text-[9.5px] leading-[12px] text-faint">
        {MOCK_WORKFLOW_CONTRACT_NOTE}
      </p>
      <ul className="mt-2 space-y-2">
        {messages.map((message) => (
          <li
            key={message.id}
            className="rounded-[8px] border border-line-soft bg-surface-soft px-2.5 py-2"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="min-w-0 truncate text-[11px] leading-[14px] font-semibold text-ink">
                {message.authorName}
              </span>
              <span className="shrink-0 text-[9.5px] leading-[12px] text-faint">
                {formatWorkflowTime(message.createdAt)}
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
