import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import { fetchAllPages, type AllPagesResult } from "@/shared/api/pagination";
import { withQueryString } from "@/shared/api/query-params";
import type {
  AccountInviteCreate,
  AccountInviteCreatedResponse,
  AccountInviteListParams,
  AccountInviteListResponse,
  AccountListParams,
  AccountListResponse,
  AccountResetPasswordRequest,
  AccountResponse,
  AccountUpdate,
} from "@/shared/api/types";

/** Загружает пагинированный список учётных записей (только для admin). */
export function listAccounts(
  params: AccountListParams = {},
  signal?: AbortSignal,
): Promise<AccountListResponse> {
  return api.get<AccountListResponse>(withQueryString(endpoints.accounts.list, params), { signal });
}

/** Загружает все страницы учётных записей. */
export function listAllAccounts(
  params: Omit<AccountListParams, "limit" | "offset"> = {},
  signal?: AbortSignal,
): Promise<AllPagesResult<AccountResponse>> {
  return fetchAllPages(
    (pagination, pageSignal) => listAccounts({ ...params, ...pagination }, pageSignal),
    { signal },
  );
}

/** Загружает пагинированный список приглашений с фильтрацией по сотруднику и статусу. */
export function listAccountInvites(
  params: AccountInviteListParams = {},
  signal?: AbortSignal,
): Promise<AccountInviteListResponse> {
  return api.get<AccountInviteListResponse>(withQueryString(endpoints.accounts.invites, params), {
    signal,
  });
}

/** Создаёт одноразовый инвайт на регистрацию учётной записи сотрудника. */
export function createAccountInvite(
  payload: AccountInviteCreate,
): Promise<AccountInviteCreatedResponse> {
  return api.post<AccountInviteCreatedResponse>(endpoints.accounts.invites, payload);
}

/** Изменяет системную роль или статус активности учётной записи. */
export function updateAccount(accountId: number, payload: AccountUpdate): Promise<AccountResponse> {
  return api.patch<AccountResponse>(endpoints.accounts.detail(accountId), payload);
}

/** Сбрасывает пароль учётной записи и отзывает активные сессии. */
export function resetAccountPassword(
  accountId: number,
  payload: AccountResetPasswordRequest,
): Promise<void> {
  return api.post<void>(endpoints.accounts.resetPassword(accountId), payload);
}
