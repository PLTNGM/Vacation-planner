import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type {
  VacationBalanceAccrualCreate,
  VacationBalanceAdjustmentCreate,
  VacationBalanceSummaryResponse,
} from "@/shared/api/types";

import { accrueVacationBalance, adjustVacationBalance, getVacationBalance } from "./api";

/** Ключи TanStack Query для баланса отпусков сотрудников. */
export const vacationBalanceKeys = {
  all: ["vacation-balances"] as const,
  details: () => [...vacationBalanceKeys.all, "detail"] as const,
  detail: (employeeId: number) => [...vacationBalanceKeys.details(), employeeId] as const,
};

/** Запрос сводки баланса отпуска сотрудника. */
export function useVacationBalanceQuery(
  employeeId: number | undefined,
  options?: { enabled?: boolean },
) {
  const isValidId = employeeId !== undefined && Number.isInteger(employeeId) && employeeId >= 1;

  return useQuery<VacationBalanceSummaryResponse>({
    queryKey: vacationBalanceKeys.detail(isValidId ? employeeId : 0),
    queryFn: ({ signal }) => getVacationBalance(employeeId as number, signal),
    enabled: isValidId && (options?.enabled ?? true),
  });
}

export type AccrueVacationBalanceVariables = {
  employeeId: number;
  payload: VacationBalanceAccrualCreate;
};

/** Мутация начисления ежегодного отпуска за год. */
export function useAccrueVacationBalanceMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ employeeId, payload }: AccrueVacationBalanceVariables) =>
      accrueVacationBalance(employeeId, payload),
    onSuccess: async (_data, { employeeId }) => {
      await queryClient.invalidateQueries({ queryKey: vacationBalanceKeys.detail(employeeId) });
    },
  });
}

export type AdjustVacationBalanceVariables = {
  employeeId: number;
  payload: VacationBalanceAdjustmentCreate;
};

/** Мутация ручной корректировки баланса отпуска. */
export function useAdjustVacationBalanceMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ employeeId, payload }: AdjustVacationBalanceVariables) =>
      adjustVacationBalance(employeeId, payload),
    onSuccess: async (_data, { employeeId }) => {
      await queryClient.invalidateQueries({ queryKey: vacationBalanceKeys.detail(employeeId) });
    },
  });
}
