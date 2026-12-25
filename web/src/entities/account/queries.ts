import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AllPagesResult } from "@/shared/api/pagination";
import type {
  AccountInviteCreate,
  AccountInviteListParams,
  AccountInviteListResponse,
  AccountListParams,
  AccountListResponse,
  AccountResetPasswordRequest,
  AccountResponse,
  AccountUpdate,
} from "@/shared/api/types";

import {
  createAccountInvite,
  listAccountInvites,
  listAccounts,
  listAllAccounts,
  resetAccountPassword,
  updateAccount,
} from "./api";

/** Ключи TanStack Query для учётных записей и приглашений. */
export const accountKeys = {
  all: ["accounts"] as const,
  lists: () => [...accountKeys.all, "list"] as const,
  list: (params: AccountListParams) => [...accountKeys.lists(), params] as const,
  allList: (params: Omit<AccountListParams, "limit" | "offset">) =>
    [...accountKeys.lists(), "all", params] as const,
  invites: () => [...accountKeys.all, "invites"] as const,
  inviteList: (params: AccountInviteListParams) => [...accountKeys.invites(), params] as const,
};

/**
 * Запрос списка учётных записей.
 * Для ролей ниже admin передавайте `options.enabled = false`, чтобы не вызывать /api/v1/accounts.
 */
export function useAccountsQuery(params: AccountListParams = {}, options?: { enabled?: boolean }) {
  return useQuery<AccountListResponse>({
    queryKey: accountKeys.list(params),
    queryFn: ({ signal }) => listAccounts(params, signal),
    enabled: options?.enabled ?? true,
  });
}

/** Запрос всех страниц учётных записей (с авто-пагинацией по 200). */
export function useAllAccountsQuery(
  params: Omit<AccountListParams, "limit" | "offset"> = {},
  options?: { enabled?: boolean },
) {
  return useQuery<AllPagesResult<AccountResponse>>({
    queryKey: accountKeys.allList(params),
    queryFn: ({ signal }) => listAllAccounts(params, signal),
    enabled: options?.enabled ?? true,
  });
}

/** Запрос списка приглашений с фильтрацией по сотруднику и статусу. */
export function useAccountInvitesQuery(
  params: AccountInviteListParams = {},
  options?: { enabled?: boolean },
) {
  return useQuery<AccountInviteListResponse>({
    queryKey: accountKeys.inviteList(params),
    queryFn: ({ signal }) => listAccountInvites(params, signal),
    enabled: options?.enabled ?? true,
  });
}

/** Мутация выпуска одноразового приглашения для сотрудника. */
export function useCreateAccountInviteMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: AccountInviteCreate) => createAccountInvite(payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: accountKeys.all });
    },
  });
}

export type UpdateAccountVariables = {
  accountId: number;
  payload: AccountUpdate;
};

/** Мутация обновления системной роли или статуса учётной записи. */
export function useUpdateAccountMutation() {
  const queryClient = useQueryClient();

  return useMutation<AccountResponse, Error, UpdateAccountVariables>({
    mutationFn: ({ accountId, payload }) => updateAccount(accountId, payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: accountKeys.all });
    },
  });
}

export type ResetAccountPasswordVariables = {
  accountId: number;
  payload: AccountResetPasswordRequest;
};

/** Мутация административного сброса пароля учётной записи. */
export function useResetAccountPasswordMutation() {
  return useMutation<void, Error, ResetAccountPasswordVariables>({
    mutationFn: ({ accountId, payload }) => resetAccountPassword(accountId, payload),
  });
}
