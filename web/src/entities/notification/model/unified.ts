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
  type: NotificationType;
  title: string;
  text: string;
  link: string;
  isRead: boolean;
  createdAt: string;
  actor: string | null;
  recipientEmployeeId: number | null;
  recipientAccountId: number | null;
  /** Идентификатор уведомления о коллизии для существующего API read/read-all. */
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
  deadline_approaching: {
    label: "Приближается дедлайн",
    roles: ["employee", "manager"],
  },
  import_completed: { label: "Импорт календаря завершён", roles: ["admin"] },
  import_failed: { label: "Ошибка импорта календаря", roles: ["admin"] },
};

export const NOTIFICATION_TYPE_LABELS: Record<NotificationType, string> = Object.fromEntries(
  Object.entries(NOTIFICATION_TYPE_META).map(([type, meta]) => [type, meta.label]),
) as Record<NotificationType, string>;

/**
 * Контракт backend для workflow-уведомлений (#89).
 * Сейчас реально доступны только уведомления о коллизиях (GET /api/v1/notifications).
 */
export const WORKFLOW_NOTIFICATIONS_CONTRACT = [
  "Сейчас подключены реальные уведомления о коллизиях: GET /api/v1/notifications, POST /api/v1/notifications/{id}/read, POST /api/v1/notifications/read-all.",
  "Для workflow-уведомлений нужен backend-эндпоинт GET /api/v1/notifications/feed с полями: id, recipient_account_id, type, title, text, link, is_read, created_at, actor.",
  "События: сотрудник — request_approved, request_returned, request_comment, manager_message, campaign_started, deadline_approaching; руководитель — request_submitted, employee_reply, collision_in_group, deadline_approaching; администратор — campaign_started, campaign_completed, problem_group, import_failed.",
  "Отметка прочитанными: POST /api/v1/notifications/{id}/read и POST /api/v1/notifications/read-all по recipient_account_id; поле link ведёт к заявке, Ганту или кампании.",
].join(" ");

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
    case "import_completed":
    case "import_failed":
      return "/admin/calendar";
    default:
      return "/admin/approvals";
  }
}

/** Преобразует реальное уведомление о коллизии в единый формат UI. */
export function mapCollisionNotification(
  notification: CollisionNotificationResponse,
): UnifiedNotification {
  return {
    id: `collision-${notification.id}`,
    source: "collision",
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

/** Преобразует запись будущего workflow-эндпоинта /notifications/feed в единый формат UI. */
export function mapWorkflowNotification(
  notification: WorkflowNotificationResponse,
): UnifiedNotification {
  return {
    id: `workflow-${notification.id}`,
    source: "workflow",
    type: notification.type,
    title: notification.title,
    text: notification.text,
    link: notification.link?.trim() || fallbackLinkForType(notification.type),
    isRead: notification.is_read,
    createdAt: notification.created_at,
    actor: notification.actor,
    recipientEmployeeId: null,
    recipientAccountId: notification.recipient_account_id,
    collisionNotificationId: null,
  };
}

/** Подбирает ссылку перехода с учётом роли (у сотрудника свои разделы). */
export function resolveNotificationLinkForRole(
  notification: UnifiedNotification,
  role: SystemRole | null | undefined,
): string {
  if (role !== "employee") return notification.link;
  switch (notification.type) {
    case "collision":
    case "collision_in_group":
    case "campaign_published":
      return "/my-schedule";
    case "campaign_started":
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
