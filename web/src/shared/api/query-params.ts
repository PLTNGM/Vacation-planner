export type QueryParamValue = string | number | boolean | undefined | null;

/** Сериализует параметры запроса в query-строку, пропуская `undefined`, `null` и пустые строки. */
export function buildQueryString(params: Record<string, QueryParamValue>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") {
      continue;
    }
    search.set(key, String(value));
  }
  return search.toString();
}

/** Добавляет query-параметры к базовому пути, если среди них есть непустые значения. */
export function withQueryString(basePath: string, params: Record<string, QueryParamValue>): string {
  const query = buildQueryString(params);
  return query ? `${basePath}?${query}` : basePath;
}
