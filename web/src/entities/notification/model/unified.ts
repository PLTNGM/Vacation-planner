import type {
  CollisionNotificationResponse,
  UnifiedNotificationType,
  WorkflowNotificationResponse,
} from "@/shared/api/types";
import type { SystemRole } from "@/shared/config/permissions";

export type NotificationType = UnifiedNotificationType;

export type NotificationSource = "collision" | "workflow";

export type NotificationFilter = "all" | "unread";

export type NotificationRecipientRole = "employee" | "manager" | "admin";

/** Единая модель уведомления для колокольчика и страницы уведомлений. */
export type UnifiedNotification = {
  id: string;
  source: NotificationSource;
  entityId: number;
  type: NotificationType;
  title: string;
  text: string;
  link: string;
  isRead: boolean;
  createdAt: string;
  actor: string | null;
  recipientEmployeeId: number | null;
  recipientAccountId: number | null;
  /** Идентификатор уведомления о коллизии для совместимости с legacy API. */
  collisionNotificationId: number | null;
};

export const NOTIFICATION_TYPE_META: Record<
  NotificationType,
  { label: string; roles: NotificationRecipientRole[] }
> = {
  collision: { label: "Коллизия", roles: ["employee", "manager"] },
  request_approved: { label: "Заявка согласована", roles: ["employee"] },
  request_returned: { label: "Возврат на доработку", roles: ["employee"] },
  request_rejected: { label: "Заявка отклонена", roles: ["employee"] },
  request_comment: { label: "Комментарий руководителя", roles: ["employee"] },
  manager_message: { label: "Сообщение руководителя", roles: ["employee"] },
  request_submitted: { label: "Новая заявка", roles: ["manager"] },
  employee_reply: { label: "Ответ сотрудника", roles: ["manager"] },
  collision_in_group: { label: "Коллизия в группе", roles: ["manager"] },
  problem_group: { label: "Проблемная группа", roles: ["admin"] },
  campaign_started: { label: "Кампания запущена", roles: ["employee", "admin"] },
  campaign_published: { label: "Кампания опубликована", roles: ["employee", "manager"] },
  campaign_completed: { label: "Кампания завершена", roles: ["admin"] },
  campaign_reminder: {
    label: "Напоминание по кампании",
    roles: ["employee", "manager", "admin"],
  },
  deadline_approaching: {
    label: "Приближается дедлайн",
    roles: ["employee", "manager"],
  },
  import_completed: { label: "Импорт сотрудников завершён", roles: ["admin"] },
  import_failed: { label: "Ошибка импорта сотрудников", roles: ["admin"] },
};

export const NOTIFICATION_TYPE_LABELS: Record<NotificationType, string> = Object.fromEntries(
  Object.entries(NOTIFICATION_TYPE_META).map(([type, meta]) => [type, meta.label]),
) as Record<NotificationType, string>;

function fallbackLinkForType(type: NotificationType): string {
  switch (type) {
    case "collision":
    case "collision_in_group":
      return "/admin/graphics";
    case "campaign_started":
    case "campaign_published":
    case "campaign_completed":
    case "problem_group":
      return "/admin/campaigns";
    case "campaign_reminder":
      return "/dashboard";
    case "import_completed":
    case "import_failed":
      return "/admin/employees/import";
    default:
      return "/admin/approvals";
  }
}

/** Преобразует реальное уведомление о коллизии в единый формат UI. */
export function mapCollisionNotification(
  notification: CollisionNotificationResponse,
): UnifiedNotification {
  return {
    id: `col:${notification.id}`,
    source: "collision",
    entityId: notification.id,
    type: "collision",
    title: `${notification.control_group_name} · ${notification.role_name}`,
    text: notification.message,
    link: `/admin/graphics?group_id=${notification.control_group_id}`,
    isRead: notification.is_read,
    createdAt: notification.created_at,
    actor: notification.sender_full_name,
    recipientEmployeeId: notification.recipient_employee_id,
    recipientAccountId: null,
    collisionNotificationId: notification.id,
  };
}

/** Преобразует элемент объединённой ленты /notifications/feed в единый формат UI. */
export function mapWorkflowNotification(
  notification: WorkflowNotificationResponse,
): UnifiedNotification {
  return {
    id: notification.id,
    source: notification.source,
    entityId: notification.entity_id,
    type: notification.type,
    title: notification.title,
    text: notification.text,
    link: notification.link?.trim() || fallbackLinkForType(notification.type),
    isRead: notification.is_read,
    createdAt: notification.created_at,
    actor: notification.actor,
    recipientEmployeeId: null,
    recipientAccountId: null,
    collisionNotificationId: notification.source === "collision" ? notification.entity_id : null,
  };
}

/** Подбирает ссылку перехода с учётом роли (у сотрудника свои разделы). */
export function resolveNotificationLinkForRole(
  notification: UnifiedNotification,
  role: SystemRole | null | undefined,
): string {
  if (role !== "employee") return notification.link;
  if (
    notification.link.startsWith("/my-vacations") ||
    notification.link.startsWith("/my-schedule") ||
    notification.link.startsWith("/dashboard")
  ) {
    return notification.link;
  }
  switch (notification.type) {
    case "collision":
    case "collision_in_group":
    case "campaign_published":
      return "/my-schedule";
    case "campaign_started":
    case "campaign_reminder":
    case "deadline_approaching":
      return "/dashboard";
    default:
      return "/my-vacations";
  }
}

export function filterUnifiedNotifications(
  notifications: readonly UnifiedNotification[],
  filter: NotificationFilter,
): UnifiedNotification[] {
  if (filter === "unread") {
    return notifications.filter((notification) => !notification.isRead);
  }
  return [...notifications];
}

export function countUnreadNotifications(
  notifications: readonly UnifiedNotification[],
): number {
  return notifications.filter((notification) => !notification.isRead).length;
}
