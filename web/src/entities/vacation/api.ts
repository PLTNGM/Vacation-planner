import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import type {
  VacationCalculateRequest,
  VacationCalculateResponse,
} from "@/shared/api/types";

/** Рассчитывает календарные, списываемые и праздничные дни по списку периодов. */
export function calculateVacation(
  payload: VacationCalculateRequest,
): Promise<VacationCalculateResponse> {
  return api.post<VacationCalculateResponse>(endpoints.vacations.calculate, payload);
}
