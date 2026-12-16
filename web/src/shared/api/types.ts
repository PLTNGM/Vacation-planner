import type { SystemRole } from "@/shared/config/permissions";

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
