import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import type {
  CollisionNotificationListResponse,
  CollisionNotificationResponse,
  NotificationListQueryParams,
  NotificationReadAllRequest,
  NotificationReadAllResponse,
} from "@/shared/api/types";

function buildNotificationsQueryString(params: NotificationListQueryParams): string {
  const search = new URLSearchParams();
  if (params.recipient_employee_id !== undefined) {
    search.set("recipient_employee_id", String(params.recipient_employee_id));
  }
  if (params.control_group_id !== undefined) {
    search.set("control_group_id", String(params.control_group_id));
  }
  if (params.status !== undefined) {
    search.set("status", params.status);
  }
  if (params.is_read !== undefined) {
    search.set("is_read", String(params.is_read));
  }
  if (params.limit !== undefined) {
    search.set("limit", String(params.limit));
  }
  if (params.offset !== undefined) {
    search.set("offset", String(params.offset));
  }
  return search.toString();
}

/** Загружает пагинированный список уведомлений о коллизиях. */
export function fetchNotifications(
  params: NotificationListQueryParams = {},
  signal?: AbortSignal,
): Promise<CollisionNotificationListResponse> {
  const query = buildNotificationsQueryString(params);
  const path = query ? `${endpoints.notifications.list}?${query}` : endpoints.notifications.list;
  return api.get<CollisionNotificationListResponse>(path, { signal });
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
