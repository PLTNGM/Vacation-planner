import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type {
  AccountInviteCreate,
  AccountListParams,
  AccountListResponse,
} from "@/shared/api/types";

import { createAccountInvite, listAccounts } from "./api";

/** Ключи TanStack Query для учётных записей. */
export const accountKeys = {
  all: ["accounts"] as const,
  lists: () => [...accountKeys.all, "list"] as const,
  list: (params: AccountListParams) => [...accountKeys.lists(), params] as const,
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
