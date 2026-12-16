import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import type {
  VacationBalanceAccrualCreate,
  VacationBalanceAdjustmentCreate,
  VacationBalanceEntryResponse,
  VacationBalanceSummaryResponse,
} from "@/shared/api/types";

/** Возвращает сводный баланс отпуска сотрудника. */
export function getVacationBalance(
  employeeId: number,
  signal?: AbortSignal,
): Promise<VacationBalanceSummaryResponse> {
  return api.get<VacationBalanceSummaryResponse>(endpoints.vacationBalance.summary(employeeId), {
    signal,
  });
}

/** Начисляет сотруднику ежегодную норму отпуска за выбранный год. */
export function accrueVacationBalance(
  employeeId: number,
  payload: VacationBalanceAccrualCreate,
): Promise<VacationBalanceEntryResponse> {
  return api.post<VacationBalanceEntryResponse>(
    endpoints.vacationBalance.accruals(employeeId),
    payload,
  );
}

/** Выполняет ручную корректировку баланса отпуска сотрудника (например, перенесённый остаток). */
export function adjustVacationBalance(
  employeeId: number,
  payload: VacationBalanceAdjustmentCreate,
): Promise<VacationBalanceEntryResponse> {
  return api.post<VacationBalanceEntryResponse>(
    endpoints.vacationBalance.adjustments(employeeId),
    payload,
  );
}
