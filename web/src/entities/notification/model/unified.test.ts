import { describe, expect, it } from "vitest";

import type {
  CollisionNotificationResponse,
  WorkflowNotificationResponse,
} from "@/shared/api/types";

import {
  countUnreadNotifications,
  filterUnifiedNotifications,
  mapCollisionNotification,
  mapWorkflowNotification,
  NOTIFICATION_TYPE_META,
  resolveNotificationLinkForRole,
} from "./unified";

const collision: CollisionNotificationResponse = {
  id: 101,
  recipient_employee_id: 42,
  recipient_full_name: "Петрова Анна Сергеевна",
  sender_employee_id: 7,
  sender_full_name: "Иванов Иван",
  control_group_id: 3,
  control_group_name: "Платформа",
  role_id: 2,
  role_name: "Разработчик",
  role_color: "#2563EB",
  collision_start_date: "2026-07-01",
  collision_end_date: "2026-07-14",
  severity: "confirmed",
  status: "active",
  message: "Пересечение отпусков в группе «Платформа» по роли «Разработчик»",
  is_read: false,
  read_at: null,
  resolved_at: null,
  created_at: "2026-06-15T10:30:00Z",
  updated_at: "2026-06-15T10:30:00Z",
};

const workflowNotification: WorkflowNotificationResponse = {
  id: "wf:501",
  source: "workflow",
  entity_id: 501,
  type: "request_returned",
  title: "Заявка возвращена на доработку",
  text: "Укажите другие даты",
  link: "/dashboard",
  is_read: false,
  created_at: "2026-06-20T10:00:00Z",
  actor: "Руководитель",
};

describe("unified notifications model (#107, #89)", () => {
  it("преобразует реальное уведомление о коллизии в единый формат с col:<id> и ведёт в Гант", () => {
    const mapped = mapCollisionNotification(collision);
    expect(mapped).toMatchObject({
      id: "col:101",
      source: "collision",
      entityId: 101,
      type: "collision",
      title: "Платформа · Разработчик",
      text: "Пересечение отпусков в группе «Платформа» по роли «Разработчик»",
      link: "/admin/graphics?group_id=3",
      isRead: false,
      createdAt: "2026-06-15T10:30:00Z",
      actor: "Иванов Иван",
      recipientEmployeeId: 42,
      collisionNotificationId: 101,
    });
  });

  it("преобразует запись ленты /notifications/feed, подставляет fallback-ссылку и фильтрует все/непрочитанные", () => {
    const mapped = mapWorkflowNotification(workflowNotification);
    expect(mapped).toMatchObject({
      id: "wf:501",
      source: "workflow",
      entityId: 501,
      type: "request_returned",
      link: "/dashboard",
      actor: "Руководитель",
      collisionNotificationId: null,
    });
    expect(
      mapWorkflowNotification({ ...workflowNotification, link: null, type: "campaign_started" })
        .link,
    ).toBe("/admin/campaigns");

    const collisionFeedItem = mapWorkflowNotification({
      ...workflowNotification,
      id: "col:501",
      source: "collision",
      type: "collision",
      link: "/admin/graphics?group_id=3",
    });
    expect(collisionFeedItem.id).toBe("col:501");
    expect(collisionFeedItem.collisionNotificationId).toBe(501);

    const list = [
      mapCollisionNotification(collision),
      mapWorkflowNotification(workflowNotification),
      mapCollisionNotification({ ...collision, id: 102, is_read: true }),
    ];
    expect(countUnreadNotifications(list)).toBe(2);
    expect(filterUnifiedNotifications(list, "unread")).toHaveLength(2);
    expect(filterUnifiedNotifications(list, "all")).toHaveLength(3);
  });

  it("ведёт сотрудника в его разделы, сохраняет персональные query-ссылки и оставляет /admin/* ролям manager/admin", () => {
    const mappedCollision = mapCollisionNotification(collision);
    expect(resolveNotificationLinkForRole(mappedCollision, "employee")).toBe("/my-schedule");
    expect(resolveNotificationLinkForRole(mappedCollision, "manager")).toBe(
      "/admin/graphics?group_id=3",
    );
    expect(
      resolveNotificationLinkForRole(
        mapWorkflowNotification({ ...workflowNotification, type: "request_returned", link: null }),
        "employee",
      ),
    ).toBe("/my-vacations");
    expect(
      resolveNotificationLinkForRole(
        mapWorkflowNotification({
          ...workflowNotification,
          type: "request_approved",
          link: "/my-vacations?request_id=12",
        }),
        "employee",
      ),
    ).toBe("/my-vacations?request_id=12");
    expect(
      resolveNotificationLinkForRole(
        mapWorkflowNotification({
          ...workflowNotification,
          type: "deadline_approaching",
          link: null,
        }),
        "employee",
      ),
    ).toBe("/dashboard");
    for (const role of ["employee", "manager", "admin"] as const) {
      expect(
        resolveNotificationLinkForRole(
          mapWorkflowNotification({
            ...workflowNotification,
            type: "campaign_reminder",
            link: null,
          }),
          role,
        ),
      ).toBe("/dashboard");
    }
    expect(
      mapWorkflowNotification({
        ...workflowNotification,
        type: "import_completed",
        link: null,
      }).link,
    ).toBe("/admin/employees/import");
    expect(
      mapWorkflowNotification({
        ...workflowNotification,
        type: "import_failed",
        link: "/admin/employees/import?import_id=7",
      }).link,
    ).toBe("/admin/employees/import?import_id=7");
  });

  it("описывает все 17 типов событий workflow и collision для всех ролей", () => {
    expect(Object.keys(NOTIFICATION_TYPE_META)).toHaveLength(17);
    expect(NOTIFICATION_TYPE_META.request_approved.roles).toContain("employee");
    expect(NOTIFICATION_TYPE_META.request_submitted.roles).toContain("manager");
    expect(NOTIFICATION_TYPE_META.campaign_completed.roles).toContain("admin");
    expect(NOTIFICATION_TYPE_META.campaign_published.roles).toContain("employee");
    expect(NOTIFICATION_TYPE_META.campaign_reminder).toEqual({
      label: "Напоминание по кампании",
      roles: ["employee", "manager", "admin"],
    });
    expect(NOTIFICATION_TYPE_META.import_failed.roles).toContain("admin");
    expect(NOTIFICATION_TYPE_META.import_completed.label).toBe("Импорт сотрудников завершён");
    expect(NOTIFICATION_TYPE_META.import_failed.label).toBe("Ошибка импорта сотрудников");
  });
});
