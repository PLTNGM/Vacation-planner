import { env } from "@/shared/config/env";

import { ApiError, type ApiErrorDetail, type ValidationIssue } from "./errors";

type RequestOptions = Omit<RequestInit, "body" | "method"> & {
  body?: unknown;
  signal?: AbortSignal;
};

async function toApiError(response: Response): Promise<ApiError> {
  let payload: unknown;
  let issues: ValidationIssue[] = [];
  let message = `Запрос завершился с ошибкой ${response.status}`;

  try {
    payload = await response.json();
    const detail = (payload as ApiErrorDetail).detail;
    if (typeof detail === "string") {
      message = detail;
    } else if (Array.isArray(detail)) {
      issues = detail;
      message = detail[0]?.msg ?? message;
    }
  } catch {
    // тело не JSON — оставляем сообщение по статусу
  }

  return new ApiError(response.status, message, issues, payload);
}

async function request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
  const { body, headers, ...rest } = options;
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;

  const response = await fetch(`${env.apiBaseUrl}${path}`, {
    ...rest,
    method,
    headers: {
      Accept: "application/json",
      ...(body !== undefined && !isFormData ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: isFormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  if (response.status === 204) {
    // 204 No Content: тело отсутствует по контракту
    return undefined as T;
  }

  return (await response.json()) as T;
}

/** Тонкая обёртка над fetch. Компоненты и хуки ходят только через неё. */
export const api = {
  get: <T>(path: string, options?: RequestOptions) => request<T>("GET", path, options),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("POST", path, { ...options, body }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("PATCH", path, { ...options, body }),
  put: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("PUT", path, { ...options, body }),
  delete: <T>(path: string, options?: RequestOptions) => request<T>("DELETE", path, options),
};
