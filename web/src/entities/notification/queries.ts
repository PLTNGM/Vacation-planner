import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type {
  CollisionNotificationDispatchRequest,
  CollisionNotificationListResponse,
  NotificationListQueryParams,
  NotificationReadAllRequest,
  WorkflowNotificationFeedParams,
  WorkflowNotificationListResponse,
} from "@/shared/api/types";

import {
  dispatchCollisionNotifications,
  fetchNotifications,
  fetchWorkflowNotifications,
  markAllFeedNotificationsRead,
  markAllNotificationsRead,
  markFeedNotificationRead,
  markNotificationRead,
} from "./api";

export const notificationKeys = {
  all: ["notifications"] as const,
  list: (params: NotificationListQueryParams) => [...notificationKeys.all, "list", params] as const,
  workflowFeed: (params: WorkflowNotificationFeedParams) =>
    [...notificationKeys.all, "workflow-feed", params] as const,
};

/** TanStack Query хук списка уведомлений о коллизиях. */
export function useNotificationsQuery(
  params: NotificationListQueryParams = {},
  options?: { enabled?: boolean },
) {
  return useQuery<CollisionNotificationListResponse>({
    queryKey: notificationKeys.list(params),
    queryFn: ({ signal }) => fetchNotifications(params, signal),
    enabled: options?.enabled ?? true,
  });
}

/** TanStack Query хук объединённой ленты уведомлений (/api/v1/notifications/feed). */
export function useWorkflowNotificationsQuery(
  params: WorkflowNotificationFeedParams = {},
  options?: { enabled?: boolean },
) {
  return useQuery<WorkflowNotificationListResponse>({
    queryKey: notificationKeys.workflowFeed(params),
    queryFn: ({ signal }) => fetchWorkflowNotifications(params, signal),
    enabled: options?.enabled ?? true,
  });
}

/** Мутация отметки записи единой ленты (col:<id> / wf:<id>) прочитанной. */
export function useMarkFeedNotificationReadMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (feedId: string) => markFeedNotificationRead(feedId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: notificationKeys.all });
    },
  });
}

/** Мутация массовой отметки прочитанными всех записей единой ленты текущего JWT-пользователя. */
export function useMarkAllFeedNotificationsReadMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => markAllFeedNotificationsRead(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: notificationKeys.all });
    },
  });
}

/** Мутация отметки одного уведомления прочитанным с инвалидацией кеша. */
export function useMarkNotificationReadMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (notificationId: number) => markNotificationRead(notificationId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: notificationKeys.all });
    },
  });
}

/** Мутация массовой отметки уведомлений прочитанными для сотрудника. */
export function useMarkAllNotificationsReadMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: NotificationReadAllRequest) => markAllNotificationsRead(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: notificationKeys.all });
    },
  });
}

/** Мутация отправки уведомлений участникам коллизий (R3). */
export function useDispatchCollisionNotificationsMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CollisionNotificationDispatchRequest) =>
      dispatchCollisionNotifications(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: notificationKeys.all });
    },
  });
}
