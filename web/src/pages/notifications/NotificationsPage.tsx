import { Bell } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useAuth } from "@/app/providers/useAuth";
import {
  countUnreadNotifications,
  filterUnifiedNotifications,
  mapCollisionNotification,
  NOTIFICATION_TYPE_LABELS,
  resolveNotificationLinkForRole,
  useMarkAllNotificationsReadMutation,
  useMarkNotificationReadMutation,
  useNotificationsQuery,
  WORKFLOW_NOTIFICATIONS_CONTRACT,
  type NotificationFilter,
  type UnifiedNotification,
} from "@/entities/notification";
import { isApiError } from "@/shared/api/errors";
import { cn } from "@/shared/lib/cn";
import { Button, Card, EmptyState, Skeleton, StatusChip } from "@/shared/ui";

function formatNotificationDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/**
 * #89 · Страница уведомлений (`/notifications`).
 * Единый список для всех ролей: реальные уведомления о коллизиях уже подключены,
 * workflow-события подключатся после появления backend-эндпоинта /notifications/feed.
 */
export function NotificationsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [filter, setFilter] = useState<NotificationFilter>("all");

  const notificationsParams =
    user?.employeeId != null
      ? { recipient_employee_id: user.employeeId, limit: 50 }
      : { limit: 50 };
  const notificationsEnabled =
    Boolean(user) && (user?.systemRole !== "employee" || user.employeeId !== null);

  const {
    data: notificationsData,
    isPending,
    isError,
    error,
    refetch,
  } = useNotificationsQuery(notificationsParams, { enabled: notificationsEnabled });
  const markReadMutation = useMarkNotificationReadMutation();
  const markAllReadMutation = useMarkAllNotificationsReadMutation();

  const notifications = useMemo<UnifiedNotification[]>(
    () =>
      (notificationsData?.items ?? []).map((item) => {
        const mapped = mapCollisionNotification(item);
        return {
          ...mapped,
          link: resolveNotificationLinkForRole(mapped, user?.systemRole),
        };
      }),
    [notificationsData?.items, user?.systemRole],
  );
  const unreadCount = countUnreadNotifications(notifications);
  const filtered = useMemo(
    () => filterUnifiedNotifications(notifications, filter),
    [notifications, filter],
  );

  const openNotification = (notification: UnifiedNotification) => {
    if (!notification.isRead && notification.collisionNotificationId != null) {
      markReadMutation.mutate(notification.collisionNotificationId);
    }
    navigate(notification.link);
  };

  const handleMarkAllRead = () => {
    if (user?.employeeId != null) {
      markAllReadMutation.mutate({ recipient_employee_id: user.employeeId });
    }
  };

  const errorMessage = isApiError(error)
    ? error.message
    : "Не удалось загрузить уведомления. Проверьте соединение и попробуйте снова.";

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">Уведомления</h1>
          <p className="mt-2 text-body text-muted">
            События по вашим заявкам, группам и кампаниям
          </p>
        </div>
        {user?.employeeId != null ? (
          <Button
            variant="secondary"
            onClick={handleMarkAllRead}
            disabled={unreadCount === 0 || markAllReadMutation.isPending}
            className="shrink-0"
          >
            Отметить все прочитанными
          </Button>
        ) : null}
      </header>

      <Card
        title="Лента уведомлений"
        subtitle={`Всего: ${notifications.length} · непрочитанных: ${unreadCount}`}
        count={filtered.length}
        className="mt-4 min-h-0 flex-1"
        bodyClassName="flex flex-col gap-3 py-3"
      >
        <div role="tablist" aria-label="Фильтр уведомлений" className="flex flex-wrap gap-2">
          {(
            [
              { value: "all", label: "Все" },
              { value: "unread", label: "Непрочитанные" },
            ] as const
          ).map((option) => {
            const active = filter === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(option.value)}
                className={cn(
                  "inline-flex h-8 items-center rounded-[8px] border px-3 text-[11.5px] leading-[14px] font-semibold transition-colors",
                  active
                    ? "border-ink bg-ink text-onDark"
                    : "border-line bg-surface text-ink-soft hover:bg-surface-soft",
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        {isPending ? (
          <div className="flex flex-col gap-2" aria-label="Загрузка уведомлений">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-20 w-full" />
            ))}
          </div>
        ) : isError ? (
          <div
            role="alert"
            className="flex flex-col items-start gap-2 rounded-[10px] border border-danger-border bg-danger-soft px-3.5 py-3"
          >
            <p className="text-[11.5px] leading-[15px] text-danger">{errorMessage}</p>
            <Button
              variant="secondary"
             
              className="h-8 text-[11px]"
              onClick={() => {
                void refetch();
              }}
            >
              Повторить
            </Button>
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Bell size={28} strokeWidth={1.5} />}
            title={
              filter === "unread"
                ? "Непрочитанных уведомлений нет"
                : "Новых уведомлений нет"
            }
            description={
              filter === "unread"
                ? "Все уведомления прочитаны."
                : "Когда появятся уведомления о коллизиях или событиях кампании, они отобразятся здесь."
            }
          />
        ) : (
          <ul aria-label="Список уведомлений" className="space-y-2">
            {filtered.map((notification) => (
              <li
                key={notification.id}
                className={cn(
                  "flex items-start gap-2.5 rounded-[10px] border px-3.5 py-3 transition-colors",
                  notification.isRead
                    ? "border-line-soft bg-surface"
                    : "border-accent-border bg-accent-soft/40",
                )}
              >
                <button
                  type="button"
                  onClick={() => openNotification(notification)}
                  className="min-w-0 flex-1 cursor-pointer text-left"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="flex items-center gap-2 text-[12px] leading-[15px] font-semibold text-ink">
                      {!notification.isRead ? (
                        <span
                          aria-hidden
                          className="h-1.5 w-1.5 shrink-0 rounded-pill bg-accent"
                        />
                      ) : null}
                      {notification.title}
                    </p>
                    <span className="shrink-0 text-[10.5px] leading-[13px] text-faint">
                      {formatNotificationDate(notification.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1 text-[11.5px] leading-[15px] text-ink-soft">
                    {notification.text}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10.5px] leading-[13px] text-muted">
                    <StatusChip size="compact" tone="accentSoft">
                      {NOTIFICATION_TYPE_LABELS[notification.type]}
                    </StatusChip>
                    <span>
                      {notification.source === "collision"
                        ? "Реальное уведомление о коллизии"
                        : "Workflow-уведомление"}
                    </span>
                    {notification.actor ? <span>· {notification.actor}</span> : null}
                  </div>
                </button>
                {!notification.isRead && notification.collisionNotificationId != null ? (
                  <Button
                    variant="secondary"
                   
                    aria-label={`Отметить прочитанным: ${notification.title}`}
                    className="h-8 shrink-0 text-[11px]"
                    onClick={() =>
                      markReadMutation.mutate(notification.collisionNotificationId as number)
                    }
                  >
                    Прочитано
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div
        role="note"
        aria-label="Контракт workflow-уведомлений"
        className="mt-3 shrink-0 rounded-[10px] border border-line-soft bg-surface-soft px-4 py-2.5 text-[11px] leading-[15px] text-muted"
      >
        {WORKFLOW_NOTIFICATIONS_CONTRACT}
      </div>
    </div>
  );
}
