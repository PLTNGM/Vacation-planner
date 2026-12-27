import type { SystemRole } from "@/shared/config/permissions";

export type PaginationParams = {
  limit?: number;
  offset?: number;
};

export type PaginatedResponse<T> = {
  items: T[];
  total: number;
  limit: number;
  offset: number;
};

export type Pagination = {
  page: number;
  perPage: number;
  total: number;
};

export type Paginated<T> = {
  items: T[];
  pagination: Pagination;
};

export type SortDirection = "asc" | "desc";

export type Sort = {
  field: string;
  direction: SortDirection;
};

export type ResponsibilityScopeKind = "none" | "all" | "department" | "groups";

export type AccountResponse = {
  id: number;
  employee_id: number | null;
  employee_full_name: string | null;
  email: string;
  system_role: SystemRole;
  is_active: boolean;
  responsibility_scope: ResponsibilityScopeKind;
  scope_department_id: number | null;
  scope_group_ids: number[];
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
};

export type AuthTokenResponse = {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
  expires_in: number;
  account: AccountResponse;
};

export type AuthLoginRequest = {
  email: string;
  password: string;
};

export type AuthRegisterRequest = {
  invite_token: string;
  password: string;
};

export type AuthRefreshRequest = {
  refresh_token: string;
};

export type AuthLogoutRequest = {
  refresh_token: string;
};

export type RoleResponse = {
  id: number;
  name: string;
  description: string | null;
  color: string;
  created_at: string;
  updated_at: string;
};

export type RoleBriefResponse = {
  id: number;
  name: string;
  color: string;
};

export type RoleCreate = {
  name: string;
  description?: string | null;
  color: string;
};

export type RoleUpdate = {
  name?: string | null;
  description?: string | null;
  color?: string | null;
};

export type DepartmentResponse = {
  id: number;
  name: string;
  parent_id: number | null;
  is_active: boolean;
  employees_count: number;
  children_count: number;
  created_at: string;
  updated_at: string;
};

export type DepartmentListParams = {
  status?: EntityStatusFilter;
};

export type DepartmentCreate = {
  name: string;
  parent_id?: number | null;
  is_active?: boolean;
};

export type DepartmentUpdate = {
  name?: string | null;
  parent_id?: number | null;
  is_active?: boolean | null;
};

export type PositionResponse = {
  id: number;
  name: string;
  is_active: boolean;
  employees_count: number;
  created_at: string;
  updated_at: string;
};

export type PositionListParams = {
  status?: EntityStatusFilter;
};

export type PositionCreate = {
  name: string;
  is_active?: boolean;
};

export type PositionUpdate = {
  name?: string | null;
  is_active?: boolean | null;
};

export type CalendarDayType = "holiday" | "day_off" | "shortened" | "working_day";
export type CalendarDaySource = "xml_import" | "manual";

export type CalendarYearMetaResponse = {
  year: number;
  xml_date: string | null;
  lang: string | null;
  country: string | null;
  imported_at: string;
  last_import_created: number | null;
  last_import_updated: number | null;
  last_import_deleted: number | null;
  last_import_skipped_manual: number | null;
};

export type CalendarDayResponse = {
  day_date: string;
  day_type: CalendarDayType;
  title: string | null;
  transferred_from: string | null;
  source: CalendarDaySource;
  note: string | null;
  created_at: string;
  updated_at: string;
};

export type CalendarResponse = {
  years: CalendarYearMetaResponse[];
  days: CalendarDayResponse[];
};

export type CalendarQueryParams =
  | {
      year: number;
      day_type?: CalendarDayType;
      source?: CalendarDaySource;
    }
  | {
      date_from: string;
      date_to: string;
      day_type?: CalendarDayType;
      source?: CalendarDaySource;
    };

export type CalendarDayCreate = {
  day_date: string;
  day_type: CalendarDayType;
  title?: string | null;
  transferred_from?: string | null;
  note?: string | null;
};

export type CalendarDayUpdate = {
  day_type?: CalendarDayType | null;
  title?: string | null;
  transferred_from?: string | null;
  note?: string | null;
};

export type CalendarImportResponse = {
  year: number;
  xml_date: string | null;
  imported_at: string;
  overwrite_manual: boolean;
  created: number;
  updated: number;
  deleted: number;
  skipped_manual: number;
  skipped_manual_dates: string[];
};

export type CollisionNotificationSeverity = "potential" | "confirmed";
export type CollisionNotificationStatus = "active" | "resolved";

export type CollisionNotificationResponse = {
  id: number;
  recipient_employee_id: number;
  recipient_full_name: string;
  sender_employee_id: number | null;
  sender_full_name: string | null;
  control_group_id: number;
  control_group_name: string;
  role_id: number;
  role_name: string;
  role_color: string;
  collision_start_date: string;
  collision_end_date: string;
  severity: CollisionNotificationSeverity;
  status: CollisionNotificationStatus;
  message: string;
  is_read: boolean;
  read_at: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
};

export type CollisionNotificationDispatchRequest = {
  control_group_id: number;
  role_id?: number | null;
  date_from?: string | null;
  date_to?: string | null;
  recipient_employee_ids?: number[] | null;
  sender_employee_id?: number | null;
  message?: string | null;
};

export type CollisionNotificationDispatchResponse = {
  created: number;
  updated: number;
  skipped: number;
  items: CollisionNotificationResponse[];
};

export type CollisionNotificationListResponse = {
  items: CollisionNotificationResponse[];
  total: number;
  unread_count: number;
  limit: number;
  offset: number;
};

export type NotificationListQueryParams = {
  recipient_employee_id?: number;
  control_group_id?: number;
  status?: CollisionNotificationStatus;
  is_read?: boolean;
  limit?: number;
  offset?: number;
};

export type NotificationReadAllRequest = {
  recipient_employee_id: number;
  control_group_id?: number | null;
};

export type NotificationReadAllResponse = {
  recipient_employee_id: number;
  control_group_id: number | null;
  updated_count: number;
};

/** Единые типы уведомлений для всех ролей (issue #89, сценарий 7.1). */
export type UnifiedNotificationType =
  | "collision"
  | "request_approved"
  | "request_returned"
  | "request_rejected"
  | "request_comment"
  | "manager_message"
  | "request_submitted"
  | "employee_reply"
  | "collision_in_group"
  | "problem_group"
  | "campaign_started"
  | "campaign_published"
  | "campaign_completed"
  | "campaign_reminder"
  | "deadline_approaching"
  | "import_completed"
  | "import_failed";

/**
 * Единая запись ленты уведомлений (#107, #89):
 * GET /api/v1/notifications/feed → { items, total, unread_count, limit, offset }.
 * Идентификатор — составная строка ("col:<id>" | "wf:<id>").
 */
export type WorkflowNotificationType = Exclude<UnifiedNotificationType, "collision">;

export type NotificationFeedSource = "collision" | "workflow";

export type WorkflowNotificationResponse = {
  id: string;
  source: NotificationFeedSource;
  entity_id: number;
  type: UnifiedNotificationType;
  title: string;
  text: string;
  link: string | null;
  is_read: boolean;
  created_at: string;
  actor: string | null;
};

export type WorkflowNotificationListResponse = {
  items: WorkflowNotificationResponse[];
  total: number;
  unread_count: number;
  limit: number;
  offset: number;
};

export type WorkflowNotificationFeedParams = {
  is_read?: boolean;
  type?: UnifiedNotificationType;
  limit?: number;
  offset?: number;
};

export type NotificationFeedReadAllResponse = {
  updated_count: number;
  collision_updated_count: number;
  workflow_updated_count: number;
};

export type EntityStatusFilter = "active" | "archived" | "all";

export type ControlGroupResponse = {
  id: number;
  name: string;
  description: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type ControlGroupListItemResponse = ControlGroupResponse & {
  active_members_count: number;
};

export type ControlGroupListResponse = {
  items: ControlGroupListItemResponse[];
  total: number;
  limit: number;
  offset: number;
};

export type ControlGroupListParams = {
  status?: EntityStatusFilter;
  q?: string;
  limit?: number;
  offset?: number;
};

export type ControlGroupDetailParams = {
  include_archived?: boolean;
};

export type ControlGroupMemberResponse = {
  employee_id: number;
  last_name: string;
  first_name: string;
  middle_name: string | null;
  full_name: string;
  email?: string | null;
  is_active: boolean;
  roles: RoleBriefResponse[];
};

export type RoleCoverageSummaryResponse = {
  role: RoleBriefResponse;
  active_employees_count: number;
};

export type ControlGroupDetailResponse = ControlGroupResponse & {
  members: ControlGroupMemberResponse[];
  role_summary: RoleCoverageSummaryResponse[];
};

export type ControlGroupCreate = {
  name: string;
  description?: string | null;
};

export type ControlGroupUpdate = {
  name?: string | null;
  description?: string | null;
  is_active?: boolean | null;
};

export type MemberRolesUpdate = {
  role_ids: number[];
};

export type EmployeeResponse = {
  id: number;
  last_name: string;
  first_name: string;
  middle_name: string | null;
  full_name: string;
  email: string;
  tab_number: string | null;
  department_id?: number | null;
  department: string | null;
  position_id?: number | null;
  position: string | null;
  annual_vacation_days: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type EmployeePublicResponse = {
  id: number;
  last_name: string;
  first_name: string;
  middle_name: string | null;
  full_name: string;
  department_id?: number | null;
  department: string | null;
  position_id?: number | null;
  position: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type ResponsibleManagerScopeTier = "groups" | "department" | "all" | "admin_fallback";

export type ResponsibleManagerItem = {
  account_id: number;
  employee_id: number | null;
  display_name: string;
  system_role: SystemRole;
  responsibility_scope: ResponsibilityScopeKind;
};

export type ResponsibleManagersResponse = {
  employee_id: number;
  scope_tier: ResponsibleManagerScopeTier;
  items: ResponsibleManagerItem[];
};

export type EmployeeGroupAssignmentResponse = {
  control_group_id: number;
  control_group_name: string;
  control_group_is_active: boolean;
  roles: RoleBriefResponse[];
};

export type EmployeeDetailResponse = EmployeeResponse & {
  control_groups: EmployeeGroupAssignmentResponse[];
};

export type EmployeeListResponse = {
  items: EmployeeResponse[];
  total: number;
  limit: number;
  offset: number;
};

export type EmployeeListParams = {
  status?: EntityStatusFilter;
  q?: string;
  department?: string;
  control_group_id?: number;
  role_id?: number;
  limit?: number;
  offset?: number;
};

export type EmployeeDetailParams = {
  include_archived?: boolean;
};

export type EmployeeCreate = {
  last_name: string;
  first_name: string;
  middle_name?: string | null;
  email: string;
  tab_number?: string | null;
  department_id?: number | null;
  department?: string | null;
  position_id?: number | null;
  position?: string | null;
  annual_vacation_days?: number;
};

export type EmployeeUpdate = {
  last_name?: string | null;
  first_name?: string | null;
  middle_name?: string | null;
  email?: string | null;
  tab_number?: string | null;
  department_id?: number | null;
  department?: string | null;
  position_id?: number | null;
  position?: string | null;
  annual_vacation_days?: number | null;
  is_active?: boolean | null;
};

export type EmployeeImportMode = "add" | "update" | "merge";

export type EmployeeImportStatus = "preview" | "completed" | "failed";

export type EmployeeImportModeStats = {
  create: number;
  update: number;
  unchanged: number;
  skip_by_mode: number;
  error: number;
};

export type EmployeeImportErrorItem = {
  row: number;
  full_name: string;
  tab_number: string | null;
  problem: string;
};

/** Ответ предпросмотра массового импорта сотрудников (POST /employees/import/preview). */
export type EmployeeImportPreviewResponse = {
  import_id: number;
  status: "preview";
  file_name: string;
  file_size: number;
  total_rows: number;
  new_rows: number;
  existing_rows: number;
  error_rows: number;
  mode_stats: Record<EmployeeImportMode, EmployeeImportModeStats>;
  ignored_columns: string[];
  new_departments: string[];
  new_positions: string[];
  errors: EmployeeImportErrorItem[];
  errors_truncated: boolean;
  created_at: string;
  expires_at: string;
};

export type EmployeeImportConfirmRequest = {
  import_id: number;
  mode: EmployeeImportMode;
};

/** Результат подтверждения массового импорта сотрудников (POST /employees/import/confirm). */
export type EmployeeImportConfirmResponse = {
  import_id: number;
  status: "completed";
  mode: EmployeeImportMode;
  total_rows: number;
  created: number;
  updated: number;
  unchanged: number;
  skipped_by_mode: number;
  error_rows: number;
  created_departments: string[];
  created_positions: string[];
  confirmed_at: string;
  protocol_url: string;
};

export type EmployeeImportConflictResponse = {
  detail: string;
  import_id: number;
};

export type EmployeeImportListItemResponse = {
  id: number;
  status: EmployeeImportStatus;
  mode: EmployeeImportMode | null;
  file_name: string;
  file_size: number;
  total_rows: number;
  created_count: number;
  updated_count: number;
  unchanged_count: number;
  skipped_count: number;
  error_count: number;
  error_message: string | null;
  created_by_account_id: number | null;
  created_by_name: string;
  confirmed_by_account_id: number | null;
  confirmed_by_name: string | null;
  created_at: string;
  expires_at: string;
  confirmed_at: string | null;
  protocol_url: string | null;
};

export type EmployeeImportListResponse = {
  items: EmployeeImportListItemResponse[];
  total: number;
  limit: number;
  offset: number;
};

export type EmployeeImportDetailResponse = EmployeeImportListItemResponse & {
  ignored_columns: string[];
  created_departments: string[];
  created_positions: string[];
  errors: EmployeeImportErrorItem[];
  errors_truncated: boolean;
};

export type AccountUpdate = {
  system_role?: SystemRole;
  is_active?: boolean;
  responsibility_scope?: ResponsibilityScopeKind;
  scope_department_id?: number | null;
  scope_group_ids?: number[];
};

export type AccountResetPasswordRequest = {
  new_password: string;
};

export type AccountListParams = {
  employee_id?: number;
  system_role?: SystemRole;
  is_active?: boolean;
  q?: string;
  limit?: number;
  offset?: number;
};

export type AccountListResponse = {
  items: AccountResponse[];
  total: number;
  limit: number;
  offset: number;
};

export type AccountInviteStatus = "pending" | "used" | "revoked" | "expired";

export type AccountInviteCreate = {
  employee_id: number;
  system_role?: SystemRole;
  responsibility_scope?: ResponsibilityScopeKind;
  scope_department_id?: number | null;
  scope_group_ids?: number[];
};

export type AccountInviteResponse = {
  id: number;
  employee_id: number;
  employee_full_name: string;
  employee_email: string;
  system_role: SystemRole;
  responsibility_scope: ResponsibilityScopeKind;
  scope_department_id: number | null;
  scope_group_ids: number[];
  status: AccountInviteStatus;
  created_by_account_id: number | null;
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
  created_at: string;
};

export type AccountInviteListParams = {
  employee_id?: number;
  status?: AccountInviteStatus | "all";
  limit?: number;
  offset?: number;
};

export type AccountInviteListResponse = {
  items: AccountInviteResponse[];
  total: number;
  limit: number;
  offset: number;
};

export type AccountInviteCreatedResponse = AccountInviteResponse & {
  invite_token: string;
};

export type VacationBalanceSummaryResponse = {
  employee_id: number;
  employee_full_name: string;
  is_active: boolean;
  annual_vacation_days: number;
  total_balance: number;
  reserved_days: number;
  available_balance: number;
  used_days: number;
  accrued_years: number[];
};

export type VacationBalanceEntryType =
  | "annual_accrual"
  | "manual_adjustment"
  | "vacation_deduction"
  | "vacation_refund";

export type VacationBalanceEntryResponse = {
  id: number;
  employee_id: number;
  entry_type: VacationBalanceEntryType;
  days_delta: number;
  accrual_year: number | null;
  vacation_request_id: number | null;
  comment: string | null;
  created_by_employee_id: number | null;
  created_by_employee_full_name: string | null;
  created_at: string;
};

export type VacationBalanceAccrualCreate = {
  year: number;
  comment?: string | null;
  created_by_employee_id?: number | null;
};

export type VacationBalanceAdjustmentCreate = {
  days_delta: number;
  comment: string;
  created_by_employee_id?: number | null;
};

export type VacationRequestStatus =
  | "draft"
  | "pending"
  | "revision"
  | "approved"
  | "rejected"
  | "withdrawn"
  | "cancelled";

export type VacationRequestPeriodResponse = {
  id: number;
  start_date: string;
  end_date: string;
  calendar_days: number;
  vacation_days: number;
  excluded_holidays: number;
  unverified_years: number[];
  needs_revision: boolean;
  revision_note: string | null;
  sort_order: number;
};

export type VacationRequestResponse = {
  id: number;
  employee_id: number;
  employee_full_name: string;
  planning_year: number;
  status: VacationRequestStatus;
  periods: VacationRequestPeriodResponse[];
  total_calendar_days: number;
  total_vacation_days: number;
  total_excluded_holidays: number;
  unverified_years: number[];
  comment: string | null;
  submitted_at: string | null;
  reviewer_id: number | null;
  reviewer_full_name: string | null;
  reviewed_at: string | null;
  decision_comment: string | null;
  created_at: string;
  updated_at: string;
};

export type VacationRequestListResponse = {
  items: VacationRequestResponse[];
  total: number;
  limit: number;
  offset: number;
};

export type VacationRequestListParams = {
  employee_id?: number;
  planning_year?: number;
  status?: VacationRequestStatus;
  date_from?: string;
  date_to?: string;
  limit?: number;
  offset?: number;
};

export type VacationRequestDecisionRequest = {
  comment?: string | null;
  reviewer_id?: number | null;
};

export type VacationRequestApproveRequest = VacationRequestDecisionRequest & {
  /** Принудительное согласование при подтверждённой коллизии (обработка 409). */
  force?: boolean;
};

export type RevisionReasonCode =
  | "collision"
  | "forbidden_dates"
  | "min_continuous"
  | "other";

export type VacationRequestReturnRequest = {
  reason: RevisionReasonCode;
  period_ids: number[];
  comment?: string | null;
  reviewer_id?: number | null;
};

export type VacationRequestWithdrawRequest = {
  comment?: string | null;
};

export type VacationRequestCancelRequest = {
  comment?: string | null;
  actor_employee_id?: number | null;
};

/** Канонический статус заявки сотрудника (алиас VacationRequestStatus). */
export type EmployeeVacationStatus = VacationRequestStatus;

export type VacationPeriodPayload = {
  start_date: string;
  end_date: string;
};

export type VacationPeriodPatchPayload = VacationPeriodPayload & {
  id?: number;
};

export type VacationRequestSubmitRequest = {
  comment?: string | null;
};

/** Контракт создания черновика заявки с несколькими периодами (#104). */
export type VacationRequestDraftCreateRequest = {
  employee_id: number;
  periods: VacationPeriodPayload[];
  comment?: string | null;
};

/** Контракт обновления черновика/заявки на доработке (#104). */
export type VacationRequestDraftUpdateRequest = {
  periods?: VacationPeriodPatchPayload[];
  comment?: string | null;
};

/** Сообщение ленты по заявке (контракт #105, request_messages). */
export type VacationRequestMessageResponse = {
  id: number;
  request_id: number;
  period_id: number | null;
  author_account_id: number | null;
  author_name: string;
  author_role: "employee" | "manager" | "admin" | "system";
  kind: "message" | "revision" | "comment";
  reason: RevisionReasonCode | null;
  text: string;
  created_at: string;
};

export type VacationRequestMessageCreateRequest = {
  text: string;
  period_id?: number | null;
  kind?: "message" | "comment";
};

export type AuditScope = "request" | "group" | "campaign";

export type VacationRequestEventType =
  | "created"
  | "submitted"
  | "resubmitted"
  | "period_changed"
  | "message"
  | "comment"
  | "returned"
  | "approved"
  | "approved_with_reason"
  | "rejected"
  | "withdrawn"
  | "approval_cancelled"
  | "cancelled";

export type ControlGroupEventType =
  | "created"
  | "updated"
  | "archived"
  | "member_added"
  | "member_removed"
  | "role_changed";

/** Событие истории заявки (контракт #106, vacation_request_events). */
export type VacationRequestHistoryEventResponse = {
  id: number;
  request_id: number;
  event_type: VacationRequestEventType;
  actor_account_id: number | null;
  actor_display_name: string | null;
  comment: string | null;
  payload: Record<string, unknown>;
  is_draft_event: boolean;
  created_at: string;
};

/** Событие истории контрольной группы (контракт #106, control_group_events). */
export type ControlGroupHistoryEventResponse = {
  id: number;
  control_group_id: number;
  event_type: ControlGroupEventType;
  actor_account_id: number | null;
  actor_display_name: string | null;
  payload: Record<string, unknown>;
  created_at: string;
};

export type AuditProtocolItemResponse = {
  id: number;
  scope: AuditScope;
  entity_id: number;
  entity_title: string | null;
  event_type: string;
  actor_account_id: number | null;
  actor_display_name: string | null;
  comment: string | null;
  payload: Record<string, unknown>;
  is_draft_event: boolean;
  created_at: string;
};

export type AuditProtocolParams = {
  scope?: AuditScope;
  entity_id?: number;
  type?: string;
  author_id?: number;
  date_from?: string;
  date_to?: string;
  limit?: number;
  offset?: number;
};

export type AuditProtocolResponse = {
  schema_version: "1.0";
  items: AuditProtocolItemResponse[];
  total: number;
  limit: number;
  offset: number;
};

export type VacationCalculateRequest = {
  periods: VacationPeriodPayload[];
};

export type VacationPeriodResultResponse = {
  start_date: string;
  end_date: string;
  calendar_days: number;
  vacation_days: number;
  excluded_holidays: number;
};

export type VacationTotalsResponse = {
  calendar_days: number;
  vacation_days: number;
  excluded_holidays: number;
};

export type VacationCalculateResponse = {
  periods: VacationPeriodResultResponse[];
  total: VacationTotalsResponse;
  unverified_years: number[];
};

export type CollisionPreviewRequest = {
  employee_id: number;
  periods: VacationPeriodPayload[];
  exclude_request_id?: number | null;
  target_status?: "pending" | "approved";
};

export type CollisionPreviewResponse = {
  collisions: CollisionIntervalResponse[];
  would_block_approve: boolean;
  compliance_by_year: EmployeeComplianceResponse[];
};

export type ComplianceRuleCode =
  | "tk_125_min_14_days"
  | "annual_quota_distribution"
  | "non_working_days_only"
  | "unverified_calendar_years"
  | "max_vacation_periods";

export type ComplianceCheckStatus = "ok" | "violation" | "not_applicable";
export type ComplianceSeverity = "info" | "warning";

export type ComplianceCheckResponse = {
  code: ComplianceRuleCode;
  status: ComplianceCheckStatus;
  severity: ComplianceSeverity;
  message: string;
  details: Record<string, unknown>;
};

export type EmployeeComplianceResponse = {
  employee_id: number;
  full_name: string;
  is_active: boolean;
  year: number;
  annual_vacation_days: number;
  planned_vacation_days_in_year: number;
  has_violations: boolean;
  checks: ComplianceCheckResponse[];
};

export type CollisionKind = "collision" | "no_backup";
export type CollisionSeverity = "potential" | "confirmed" | "warning";

export type CollisionParticipantResponse = {
  employee_id: number;
  full_name: string;
  request_id: number | null;
  period_id?: number | null;
  request_status: VacationRequestStatus;
  is_read_only?: boolean;
};

export type CollisionIntervalResponse = {
  control_group_id: number;
  control_group_name: string;
  role_id: number;
  role_name: string;
  role_color: string;
  kind: CollisionKind;
  severity: CollisionSeverity;
  start_date: string;
  end_date: string;
  working_days_count: number;
  active_role_members_count: number;
  participants: CollisionParticipantResponse[];
};

export type GanttVacationStatus = VacationRequestStatus;

export type GanttVacationBarResponse = {
  request_id: number;
  period_id?: number;
  start_date: string;
  end_date: string;
  display_start_date: string;
  display_end_date: string;
  status: GanttVacationStatus;
  calendar_days: number;
  vacation_days: number;
  excluded_holidays: number;
  working_days: number;
  unverified_years: number[];
};

export type GanttMemberResponse = {
  employee_id: number;
  full_name: string;
  is_active: boolean;
  primary_color: string;
  roles: RoleBriefResponse[];
  vacations: GanttVacationBarResponse[];
  compliance: EmployeeComplianceResponse | null;
  is_read_only?: boolean;
};

export type ControlGroupGanttResponse = {
  control_group_id: number;
  control_group_name: string;
  is_active: boolean;
  year: number;
  statuses: VacationRequestStatus[];
  members: GanttMemberResponse[];
  collisions: CollisionIntervalResponse[];
};

export type CampaignStatus = "draft" | "active" | "done";
export type CampaignEventType = "created" | "updated" | "published" | "completed" | "reminded";

export type CampaignPublicResponse = {
  id: number;
  year: number;
  status: "active";
  intake_start_date: string;
  intake_end_date: string;
  approval_start_date: string;
  approval_end_date: string;
};

export type CurrentPublicCampaignResponse = {
  campaign: CampaignPublicResponse | null;
};

export type CampaignCurrentResponse = {
  id: number;
  year: number;
  status: "active";
  intake_start_date: string;
  intake_end_date: string;
  approval_start_date: string;
  approval_end_date: string;
  min_continuous_days: number;
  max_periods: number;
  active_employees_total: number;
  active_groups_total: number;
  filled_employees_count: number;
  progress_percent: number;
};

export type CurrentCampaignResponse = {
  campaign: CampaignCurrentResponse | null;
};

export type CampaignCreate = {
  year: number;
  intake_start_date: string;
  intake_end_date: string;
  approval_start_date: string;
  approval_end_date: string;
  min_continuous_days?: number;
  max_periods?: number;
  responsible_account_id?: number | null;
};

export type CampaignUpdate = {
  year?: number;
  intake_start_date?: string;
  intake_end_date?: string;
  approval_start_date?: string;
  approval_end_date?: string;
  min_continuous_days?: number;
  max_periods?: number;
  responsible_account_id?: number;
  confirm_active_edit?: boolean;
  comment?: string | null;
};

export type CampaignLifecycleActionRequest = {
  comment?: string | null;
};

export type CampaignEventResponse = {
  id: number;
  event_type: CampaignEventType;
  actor_account_id: number | null;
  actor_display_name: string | null;
  comment: string | null;
  changes: Record<string, unknown>;
  created_at: string;
};

export type CampaignResponse = {
  id: number;
  year: number;
  status: CampaignStatus;
  intake_start_date: string;
  intake_end_date: string;
  approval_start_date: string;
  approval_end_date: string;
  min_continuous_days: number;
  max_periods: number;
  responsible_account_id: number;
  responsible_display_name: string;
  active_employees_total: number;
  active_groups_total: number;
  filled_employees_count: number;
  progress_percent: number;
  published_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  last_reminder_at?: string | null;
  next_reminder_at?: string | null;
};

/** Ответ на рассылку напоминаний участникам кампании. */
export type CampaignReminderResponse = {
  campaign_id: number;
  reminded_count: number;
  skipped_count: number;
  last_reminder_at: string;
  next_reminder_at: string;
};

export type CampaignDetailResponse = CampaignResponse & {
  events: CampaignEventResponse[];
};

export type CampaignListResponse = {
  items: CampaignResponse[];
  total: number;
  limit: number;
  offset: number;
};

export type CampaignListParams = {
  status?: CampaignStatus;
  q?: string;
  limit?: number;
  offset?: number;
};

export type CampaignPreviewGroupItem = {
  id: number;
  name: string;
  active_members_count: number;
  roles_count: number;
};

export type CampaignPreviewWarningCode = "calendar_not_loaded" | "unassigned_employees";

export type CampaignPreviewWarning = {
  code: CampaignPreviewWarningCode;
  message: string;
  count?: number | null;
};

export type CampaignPreviewResponse = {
  campaign: CampaignDetailResponse;
  active_employees_total: number;
  active_groups_total: number;
  roles_count: number;
  unassigned_employees_count: number;
  calendar_loaded: boolean;
  calendar_edition: CalendarYearMetaResponse | null;
  groups: CampaignPreviewGroupItem[];
  other_active_campaign_year: number | null;
  can_publish: boolean;
  blocking_reasons: string[];
  warnings: CampaignPreviewWarning[];
};
