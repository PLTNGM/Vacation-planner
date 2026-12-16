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

export type AccountResponse = {
  id: number;
  employee_id: number | null;
  employee_full_name: string | null;
  email: string;
  system_role: SystemRole;
  is_active: boolean;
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

export type CalendarDayType = "holiday" | "day_off" | "shortened" | "working_day";
export type CalendarDaySource = "xml_import" | "manual";

export type CalendarYearMetaResponse = {
  year: number;
  xml_date: string | null;
  lang: string | null;
  country: string | null;
  imported_at: string;
};

export type CalendarHolidayBriefResponse = {
  id: number;
  title: string;
};

export type CalendarDayResponse = {
  day_date: string;
  day_type: CalendarDayType;
  holiday: CalendarHolidayBriefResponse | null;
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
  email: string;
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
  department: string | null;
  position: string | null;
  annual_vacation_days: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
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
  department?: string | null;
  position?: string | null;
  annual_vacation_days?: number;
};

export type EmployeeUpdate = {
  last_name?: string | null;
  first_name?: string | null;
  middle_name?: string | null;
  email?: string | null;
  tab_number?: string | null;
  department?: string | null;
  position?: string | null;
  annual_vacation_days?: number | null;
  is_active?: boolean | null;
};

export type AccountListParams = {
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
};

export type AccountInviteResponse = {
  id: number;
  employee_id: number;
  employee_full_name: string;
  employee_email: string;
  system_role: SystemRole;
  status: AccountInviteStatus;
  created_by_account_id: number | null;
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
  created_at: string;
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

export type VacationRequestStatus = "pending" | "approved" | "rejected" | "cancelled";

export type VacationRequestResponse = {
  id: number;
  employee_id: number;
  employee_full_name: string;
  start_date: string;
  end_date: string;
  status: VacationRequestStatus;
  calendar_days: number;
  vacation_days: number;
  excluded_holidays: number;
  unverified_years: number[];
  comment: string | null;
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
  status?: VacationRequestStatus;
  date_from?: string;
  date_to?: string;
  limit?: number;
  offset?: number;
};
