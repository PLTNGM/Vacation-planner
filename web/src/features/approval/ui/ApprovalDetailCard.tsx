import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  History,
  MessageSquare,
  XCircle,
} from "lucide-react";

import { RequestMessageFeed } from "@/features/manager-workflow";
import { cn } from "@/shared/lib/cn";
import { Button, Card, EmptyState, StatusChip } from "@/shared/ui";

import {
  formatApprovalPeriod,
  formatRequestPeriodsSummary,
  type ApprovalRequestItem,
} from "../model/approval";
import { APPROVAL_STATUS_META } from "./status";

function getCollisionSeverityLabel(severity: string): string {
  if (severity === "confirmed") return "Подтверждена";
  if (severity === "potential") return "Потенциальная";
  return "Предупреждение";
}

function getCollisionKindLabel(kind: string): string {
  return kind === "no_backup" ? "Нет замены" : "Коллизия взаимозаменяемости";
}

export type ApprovalDetailCardProps = {
  item: ApprovalRequestItem;
  onApprove: () => void;
  onOpenGantt: () => void;
  /** Точка входа R5: вернуть заявку на доработку. */
  onReturnForRevision?: () => void;
  /** Точка входа R5: отменить согласование (только администратор). */
  onCancelApproval?: () => void;
  /** Точка входа R7: открыть историю заявки. */
  onOpenHistory?: () => void;
  canCancelApproved?: boolean;
  isApproving?: boolean;
};

/** Карточка заявки на отпуск в разделе «На согласовании» (R4, R5, R7). */
export function ApprovalDetailCard({
  item,
  onApprove,
  onOpenGantt,
  onReturnForRevision,
  onCancelApproval,
  onOpenHistory,
  canCancelApproved = false,
  isApproving = false,
}: ApprovalDetailCardProps) {
  const { request, employee, compliance, groups } = item;
  const statusMeta = APPROVAL_STATUS_META[item.effectiveStatus];
  const employeeName = employee?.full_name ?? request.employee_full_name;
  const checks = compliance?.checks ?? [];

  return (
    <Card
      title="Карточка заявки"
      subtitle={`Заявка №${request.id} · ${employeeName}`}
      actions={<StatusChip tone={statusMeta.tone}>{statusMeta.label}</StatusChip>}
      className="min-h-0 min-w-0"
      bodyClassName="pt-3 pb-4"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>Изменения статуса фиксируются в истории заявки</span>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenHistory ? (
              <Button
                variant="secondary"
               
                onClick={onOpenHistory}
                className="h-8 text-[11px]"
              >
                <History aria-hidden size={14} strokeWidth={1.7} />
                История заявки
              </Button>
            ) : null}
            <Button
              variant="secondary"
             
              onClick={onOpenGantt}
              className="h-8 text-[11px]"
            >
              <ExternalLink aria-hidden size={14} strokeWidth={1.7} />
              Открыть в Ганте
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="rounded-[10px] border border-line-soft bg-surface-soft px-3.5 py-3">
          <p className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
            Период
          </p>
          <p className="mt-1 text-[13px] leading-[17px] font-semibold text-ink">
            {formatRequestPeriodsSummary(request)}
          </p>
          <p className="mt-0.5 text-[11px] leading-[14px] text-muted">
            {item.effectiveStatus === "pending"
              ? request.periods.length === 1
                ? "Один непрерывный период в заявке"
                : `Периодов в заявке: ${request.periods.length}`
              : `Статус: ${statusMeta.label}`}
          </p>
          <dl className="mt-3 grid grid-cols-3 gap-2 text-[11px] leading-[14px]">
            <div className="rounded-[8px] bg-surface px-2.5 py-2">
              <dt className="text-faint">Календарных</dt>
              <dd className="mt-0.5 font-semibold text-ink">{request.total_calendar_days} дн.</dd>
            </div>
            <div className="rounded-[8px] bg-surface px-2.5 py-2">
              <dt className="text-faint">Отпускных</dt>
              <dd className="mt-0.5 font-semibold text-ink">{request.total_vacation_days} дн.</dd>
            </div>
            <div className="rounded-[8px] bg-surface px-2.5 py-2">
              <dt className="text-faint">Рабочих</dt>
              <dd className="mt-0.5 font-semibold text-ink">
                {item.workingDays !== null ? `${item.workingDays} дн.` : "—"}
              </dd>
            </div>
          </dl>
          {request.total_excluded_holidays > 0 ? (
            <p className="mt-2 text-[10.5px] leading-[13px] text-muted">
              Исключено праздничных дней: {request.total_excluded_holidays}
            </p>
          ) : null}
        </div>

        <div>
          <p className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
            Сотрудник
          </p>
          <p className="mt-1 text-[12px] leading-[15px] font-semibold text-ink">{employeeName}</p>
          <p className="mt-0.5 text-[11px] leading-[14px] text-muted">
            {[employee?.department?.trim(), employee?.position?.trim()]
              .filter(Boolean)
              .join(" · ") || "Подразделение и должность не указаны"}
          </p>
          <p className="mt-1 text-[10.5px] leading-[13px] text-muted">
            Группы:{" "}
            {groups.length > 0
              ? groups.map((group) => group.name).join(", ")
              : "не состоит в контрольных группах"}
          </p>
        </div>

        {request.comment ? (
          <div className="rounded-[8px] border border-line-soft px-3 py-2">
            <p className="flex items-center gap-1.5 text-[10px] font-bold tracking-[0.04em] text-faint uppercase">
              <MessageSquare aria-hidden size={12} strokeWidth={1.7} />
              Комментарий сотрудника
            </p>
            <p className="mt-1 text-[11.5px] leading-[15px] text-ink-soft whitespace-pre-wrap">
              {request.comment}
            </p>
          </div>
        ) : null}

        <div>
          <p className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
            Проверки
          </p>
          {request.unverified_years.length > 0 ? (
            <p className="mt-1.5 flex items-start gap-1.5 rounded-[8px] border border-[#F4D58D] bg-[#FFF8E5] px-2.5 py-2 text-[11px] leading-[14px] text-[#7A5B00]">
              <AlertTriangle aria-hidden size={13} strokeWidth={1.7} className="mt-0.5 shrink-0" />
              Не проверены годы календаря: {request.unverified_years.join(", ")}
            </p>
          ) : null}
          {checks.length > 0 ? (
            <ul className="mt-1.5 space-y-1.5">
              {checks.map((check) => {
                const isViolation = check.status === "violation";
                return (
                  <li
                    key={check.code}
                    className={cn(
                      "flex items-start gap-1.5 rounded-[8px] border px-2.5 py-2 text-[10.5px] leading-[14px]",
                      isViolation
                        ? "border-danger-border bg-danger-soft text-danger"
                        : "border-line-soft bg-surface-soft text-muted",
                    )}
                  >
                    {isViolation ? (
                      <XCircle aria-hidden size={13} strokeWidth={1.7} className="mt-0.5 shrink-0" />
                    ) : (
                      <CheckCircle2
                        aria-hidden
                        size={13}
                        strokeWidth={1.7}
                        className="mt-0.5 shrink-0"
                      />
                    )}
                    <span>{check.message}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-1.5 text-[11px] leading-[14px] text-muted">
              {compliance
                ? "Проверки не выявили замечаний"
                : "Проверки появятся после загрузки контрольных групп"}
            </p>
          )}
        </div>

        <div>
          <p className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
            Коллизии
          </p>
          {item.collisions.length > 0 ? (
            <ul className="mt-1.5 space-y-1.5">
              {item.collisions.map(({ key, groupName, collision }) => {
                const confirmed =
                  collision.kind === "collision" && collision.severity === "confirmed";
                return (
                  <li
                    key={key}
                    className={cn(
                      "rounded-[8px] border px-2.5 py-2 text-[10.5px] leading-[14px]",
                      confirmed
                        ? "border-danger-border bg-danger-soft text-danger"
                        : "border-[#F4D58D] bg-[#FFF8E5] text-[#7A5B00]",
                    )}
                  >
                    <p className="font-semibold">
                      {getCollisionKindLabel(collision.kind)} ·{" "}
                      {getCollisionSeverityLabel(collision.severity)}
                    </p>
                    <p className="mt-0.5">
                      {groupName} · {collision.role_name} ·{" "}
                      {formatApprovalPeriod(collision.start_date, collision.end_date)}
                    </p>
                    <p className="mt-0.5">
                      Рабочих дней: {collision.working_days_count}
                      {confirmed ? " · потребуется force=true или корректировка периода" : ""}
                    </p>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-1.5 text-[11px] leading-[14px] text-muted">
              Коллизий по заявке не найдено
            </p>
          )}
        </div>

        {item.effectiveStatus === "pending" ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={onApprove} disabled={isApproving}>
                Согласовать заявку
              </Button>
              {onReturnForRevision ? (
                <Button
                  variant="secondary"
                  onClick={onReturnForRevision}
                  disabled={isApproving}
                >
                  Вернуть на доработку
                </Button>
              ) : null}
            </div>
            {item.hasConfirmedCollision ? (
              <span className="text-[10.5px] leading-[13px] text-danger">
                Есть подтверждённая коллизия — API может вернуть 409
              </span>
            ) : null}
          </div>
        ) : item.effectiveStatus === "approved" ? (
          <div className="flex flex-col gap-2">
            <EmptyState
              title="Заявка согласована"
              description={
                canCancelApproved
                  ? "Период включён в итоговый график. Согласование можно отменить только отдельным действием с обоснованием."
                  : "Период включён в итоговый график. Отмена согласования доступна только администратору через действие «Отменить согласование» с обоснованием."
              }
            />
            {canCancelApproved && onCancelApproval ? (
              <div>
                <Button
                  variant="secondary"
                  className="border-danger-border text-danger hover:bg-danger-soft"
                  onClick={onCancelApproval}
                  disabled={isApproving}
                >
                  Отменить согласование
                </Button>
              </div>
            ) : null}
          </div>
        ) : item.effectiveStatus === "revision" ? (
          <div className="flex flex-col gap-2">
            <p className="rounded-[8px] border border-line-soft bg-surface-soft px-3 py-2 text-[11px] leading-[15px] text-muted">
              Заявка возвращена на доработку. Демо-статус «На доработке» хранится в памяти вкладки
              до появления backend-статуса revision.
            </p>
            {onReturnForRevision ? (
              <div>
                <Button
                  variant="secondary"
                  onClick={onReturnForRevision}
                  disabled={isApproving}
                >
                  Вернуть на доработку
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        <RequestMessageFeed requestIds={[request.id]} />
      </div>
    </Card>
  );
}
