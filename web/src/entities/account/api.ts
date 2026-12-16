import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import type {
  AccountInviteCreate,
  AccountInviteCreatedResponse,
  AccountListParams,
  AccountListResponse,
} from "@/shared/api/types";

function buildAccountsQueryString(params: AccountListParams): string {
  const search = new URLSearchParams();
  if (params.system_role !== undefined) {
    search.set("system_role", params.system_role);
  }
  if (params.is_active !== undefined) {
    search.set("is_active", String(params.is_active));
  }
  if (params.q !== undefined && params.q !== "") {
    search.set("q", params.q);
  }
  if (params.limit !== undefined) {
    search.set("limit", String(params.limit));
  }
  if (params.offset !== undefined) {
    search.set("offset", String(params.offset));
  }
  return search.toString();
}

/** Загружает пагинированный список учётных записей (только для admin). */
export function listAccounts(
  params: AccountListParams = {},
  signal?: AbortSignal,
): Promise<AccountListResponse> {
  const query = buildAccountsQueryString(params);
  const path = query ? `${endpoints.accounts.list}?${query}` : endpoints.accounts.list;
  return api.get<AccountListResponse>(path, { signal });
}

/** Создаёт одноразовый инвайт на регистрацию учётной записи сотрудника. */
export function createAccountInvite(
  payload: AccountInviteCreate,
): Promise<AccountInviteCreatedResponse> {
  return api.post<AccountInviteCreatedResponse>(endpoints.accounts.invites, payload);
}
