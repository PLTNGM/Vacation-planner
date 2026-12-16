import type { PaginatedResponse, PaginationParams } from "./types";

export const MAX_PAGE_LIMIT = 200;
const MAX_PAGES_SAFETY_CAP = 50;

export type AllPagesResult<T> = {
  items: T[];
  total: number;
};

/**
 * Загружает все страницы пагинированного API-эндпоинта (бэкенд ограничивает `limit <= 200`)
 * с предохранителем по максимальному числу страниц.
 */
export async function fetchAllPages<T>(
  fetchPage: (params: Required<PaginationParams>, signal?: AbortSignal) => Promise<PaginatedResponse<T>>,
  options?: {
    limit?: number;
    maxPages?: number;
    signal?: AbortSignal;
  },
): Promise<AllPagesResult<T>> {
  const limit = options?.limit ?? MAX_PAGE_LIMIT;
  const maxPages = options?.maxPages ?? MAX_PAGES_SAFETY_CAP;

  const items: T[] = [];
  let offset = 0;
  let total = 0;

  for (let page = 0; page < maxPages; page += 1) {
    const response = await fetchPage({ limit, offset }, options?.signal);
    items.push(...response.items);
    total = response.total;

    if (response.items.length === 0 || items.length >= total) {
      break;
    }

    offset += response.items.length;
  }

  return { items, total };
}
