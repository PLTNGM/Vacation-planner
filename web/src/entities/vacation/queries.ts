import { useMutation, useQuery } from "@tanstack/react-query";

import type {
  VacationCalculateRequest,
  VacationCalculateResponse,
  VacationPeriodPayload,
} from "@/shared/api/types";

import { calculateVacation } from "./api";

export const vacationKeys = {
  all: ["vacations"] as const,
  calculate: (periods: readonly VacationPeriodPayload[]) =>
    [...vacationKeys.all, "calculate", periods] as const,
};

/** Запрос расчёта периодов отпуска через существующий backend API. */
export function useVacationCalculationQuery(
  periods: readonly VacationPeriodPayload[],
  options?: { enabled?: boolean },
) {
  const normalized = periods.map((period) => ({
    start_date: period.start_date,
    end_date: period.end_date,
  }));
  return useQuery<VacationCalculateResponse>({
    queryKey: vacationKeys.calculate(normalized),
    queryFn: () => calculateVacation({ periods: normalized }),
    enabled: (options?.enabled ?? true) && normalized.length > 0,
    retry: false,
  });
}

/** Мутация расчёта периодов по требованию (например, при сохранении черновика). */
export function useCalculateVacationMutation() {
  return useMutation<VacationCalculateResponse, Error, VacationCalculateRequest>({
    mutationFn: calculateVacation,
  });
}
