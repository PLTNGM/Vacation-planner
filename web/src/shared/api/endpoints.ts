/** Пути API v1. Строки не собираются в компонентах — только здесь. */
export const endpoints = {
  health: "/health",
  auth: {
    login: "/auth/login",
    refresh: "/auth/refresh",
    logout: "/auth/logout",
    me: "/auth/me",
    register: "/auth/register",
  },
  calendar: {
    list: "/calendar",
    days: "/calendar/days",
    day: (date: string) => `/calendar/days/${date}`,
    import: "/calendar/import",
    year: (year: number | string) => `/calendar/years/${year}`,
  },
  vacations: {
    calculate: "/vacations/calculate",
  },
  vacationRequests: {
    list: "/vacation-requests",
    detail: (id: number | string) => `/vacation-requests/${id}`,
    approve: (id: number | string) => `/vacation-requests/${id}/approve`,
    return: (id: number | string) => `/vacation-requests/${id}/return`,
    reject: (id: number | string) => `/vacation-requests/${id}/reject`,
    cancel: (id: number | string) => `/vacation-requests/${id}/cancel`,
    submit: (id: number | string) => `/vacation-requests/${id}/submit`,
    withdraw: (id: number | string) => `/vacation-requests/${id}/withdraw`,
    messages: (id: number | string) => `/vacation-requests/${id}/messages`,
    /** Контракт истории заявки (#106). */
    history: (id: number | string) => `/vacation-requests/${id}/history`,
    previewCollisions: "/vacation-requests/preview-collisions",
  },
  notifications: {
    list: "/notifications",
    read: (id: number | string) => `/notifications/${id}/read`,
    readAll: "/notifications/read-all",
    dispatchCollisions: "/notifications/collisions",
    /** Единая лента уведомлений (#107, #89): collision_notifications + workflow_notifications. */
    feed: "/notifications/feed",
    feedRead: (feedId: string) => `/notifications/feed/${encodeURIComponent(feedId)}/read`,
    feedReadAll: "/notifications/feed/read-all",
  },
  roles: {
    list: "/roles",
    detail: (id: number | string) => `/roles/${id}`,
  },
  departments: {
    list: "/departments",
    detail: (id: number | string) => `/departments/${id}`,
  },
  positions: {
    list: "/positions",
    detail: (id: number | string) => `/positions/${id}`,
  },
  controlGroups: {
    list: "/control-groups",
    detail: (id: number | string) => `/control-groups/${id}`,
    history: (id: number | string) => `/control-groups/${id}/history`,
    gantt: (id: number | string) => `/control-groups/${id}/gantt`,
    memberRoles: (groupId: number | string, employeeId: number | string) =>
      `/control-groups/${groupId}/members/${employeeId}/roles`,
    member: (groupId: number | string, employeeId: number | string) =>
      `/control-groups/${groupId}/members/${employeeId}`,
  },
  audit: {
    protocol: "/audit/protocol",
  },
  employees: {
    list: "/employees",
    detail: (id: number | string) => `/employees/${id}`,
    responsibleManagers: (id: number | string) => `/employees/${id}/responsible-managers`,
    importTemplate: "/employees/import/template",
    importPreview: "/employees/import/preview",
    importConfirm: "/employees/import/confirm",
    importList: "/employees/import",
    importDetail: (id: number | string) => `/employees/import/${id}`,
    importProtocol: (id: number | string) => `/employees/import/${id}/protocol`,
  },
  accounts: {
    list: "/accounts",
    detail: (id: number | string) => `/accounts/${id}`,
    resetPassword: (id: number | string) => `/accounts/${id}/reset-password`,
    invites: "/accounts/invites",
  },
  vacationBalance: {
    summary: (employeeId: number | string) => `/employees/${employeeId}/vacation-balance`,
    accruals: (employeeId: number | string) => `/employees/${employeeId}/vacation-balance/accruals`,
    adjustments: (employeeId: number | string) =>
      `/employees/${employeeId}/vacation-balance/adjustments`,
  },
  reports: {
    vacationScheduleXlsx: "/reports/vacation-schedule.xlsx",
    /** Серверная сверка формата выгрузки 1С: ЗУП 3.1 (#111, #120). */
    vacationScheduleFormatCheck: "/reports/vacation-schedule/format-check",
    /** Контракт серверного журнала выгрузок (R6, ожидает backend-реализации). */
    exportJournal: "/reports/export-journal",
  },
  campaigns: {
    publicCurrent: "/campaigns/public-current",
    current: "/campaigns/current",
    list: "/campaigns",
    detail: (id: number | string) => `/campaigns/${id}`,
    preview: (id: number | string) => `/campaigns/${id}/preview`,
    publish: (id: number | string) => `/campaigns/${id}/publish`,
    complete: (id: number | string) => `/campaigns/${id}/complete`,
    reminders: (id: number | string) => `/campaigns/${id}/reminders`,
  },
} as const;
