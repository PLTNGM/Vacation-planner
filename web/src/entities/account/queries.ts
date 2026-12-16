import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AllPagesResult } from "@/shared/api/pagination";
import type {
  AccountInviteCreate,
  AccountListParams,
  AccountListResponse,
  AccountResponse,
} from "@/shared/api/types";

import { createAccountInvite, listAccounts, listAllAccounts } from "./api";

/** Ключи TanStack Query для учётных записей. */
export const accountKeys = {
  all: ["accounts"] as const,
  lists: () => [...accountKeys.all, "list"] as const,
  list: (params: AccountListParams) => [...accountKeys.lists(), params] as const,
  allList: (params: Omit<AccountListParams, "limit" | "offset">) =>
    [...accountKeys.lists(), "all", params] as const,
};

/**
 * Запрос списка учётных записей.
 * Для ролей ниже admin передавайте `options.enabled = false`, чтобы не вызывать /api/v1/accounts.
 */
export function useAccountsQuery(
  params: AccountListParams = {},
  options?: { enabled?: boolean },
) {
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
