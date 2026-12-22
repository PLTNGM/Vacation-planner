import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import { withQueryString } from "@/shared/api/query-params";
import type {
  CollisionNotificationDispatchRequest,
  CollisionNotificationDispatchResponse,
  CollisionNotificationListResponse,
  CollisionNotificationResponse,
  NotificationListQueryParams,
  NotificationReadAllRequest,
  NotificationReadAllResponse,
  WorkflowNotificationFeedParams,
  WorkflowNotificationListResponse,
} from "@/shared/api/types";

/** Загружает пагинированный список уведомлений о коллизиях. */
export function fetchNotifications(
  params: NotificationListQueryParams = {},
  signal?: AbortSignal,
): Promise<CollisionNotificationListResponse> {
  return api.get<CollisionNotificationListResponse>(
    withQueryString(endpoints.notifications.list, params),
    { signal },
  );
}

/** Отмечает отдельное уведомление прочитанным. */
export function markNotificationRead(
  notificationId: number,
): Promise<CollisionNotificationResponse> {
  return api.post<CollisionNotificationResponse>(endpoints.notifications.read(notificationId));
}

/** Массово отмечает все уведомления сотрудника прочитанными. */
export function markAllNotificationsRead(
  payload: NotificationReadAllRequest,
): Promise<NotificationReadAllResponse> {
  return api.post<NotificationReadAllResponse>(endpoints.notifications.readAll, payload);
}

/** Отправляет уведомления участникам коллизий контрольной группы (R3). */
export function dispatchCollisionNotifications(
  payload: CollisionNotificationDispatchRequest,
): Promise<CollisionNotificationDispatchResponse> {
  return api.post<CollisionNotificationDispatchResponse>(
    endpoints.notifications.dispatchCollisions,
    payload,
  );
}

/**
 * Загружает единую ленту workflow-уведомлений (контракт issue #89).
 * Вызывать после появления backend-эндпоинта GET /api/v1/notifications/feed.
 */
export function fetchWorkflowNotifications(
  params: WorkflowNotificationFeedParams = {},
  signal?: AbortSignal,
): Promise<WorkflowNotificationListResponse> {
  return api.get<WorkflowNotificationListResponse>(
    withQueryString(endpoints.notifications.feed, params),
    { signal },
  );
}
