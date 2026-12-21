import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import { withQueryString } from "@/shared/api/query-params";
import type {
  PositionCreate,
  PositionListParams,
  PositionResponse,
  PositionUpdate,
} from "@/shared/api/types";

/** Возвращает список должностей со счётчиком сотрудников. */
export function listPositions(params: PositionListParams = {}): Promise<PositionResponse[]> {
  return api.get<PositionResponse[]>(
    withQueryString(endpoints.positions.list, { status: params.status }),
  );
}

/** Возвращает должность по идентификатору. */
export function getPosition(positionId: number): Promise<PositionResponse> {
  return api.get<PositionResponse>(endpoints.positions.detail(positionId));
}

/** Создаёт новую должность в справочнике. */
export function createPosition(payload: PositionCreate): Promise<PositionResponse> {
  return api.post<PositionResponse>(endpoints.positions.list, payload);
}

/** Частично обновляет должность. */
export function updatePosition(
  positionId: number,
  payload: PositionUpdate,
): Promise<PositionResponse> {
  return api.patch<PositionResponse>(endpoints.positions.detail(positionId), payload);
}

/** Физически удаляет должность из справочника. */
export function deletePosition(positionId: number): Promise<void> {
  return api.delete<void>(endpoints.positions.detail(positionId));
}
