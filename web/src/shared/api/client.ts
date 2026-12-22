import { env } from "@/shared/config/env";

import {
  clearAuthTokens,
  getAccessToken,
  getAuthSessionGeneration,
  getRefreshToken,
  getRememberMe,
  notifyUnauthorized,
  setAuthTokens,
} from "./auth-storage";
import { endpoints } from "./endpoints";
import { ApiError, type ApiErrorDetail, type ValidationIssue } from "./errors";
import type { AuthRefreshRequest, AuthTokenResponse } from "./types";

type RequestOptions = Omit<RequestInit, "body" | "method"> & {
  body?: unknown;
  signal?: AbortSignal;
};

const PUBLIC_AUTH_PATHS = new Set<string>([
  endpoints.auth.login,
  endpoints.auth.refresh,
  endpoints.auth.logout,
  endpoints.auth.register,
  endpoints.campaigns.publicCurrent,
]);

let inFlightRefresh: Promise<AuthTokenResponse> | null = null;

function isPublicAuthPath(path: string): boolean {
  const cleanPath = path.split("?")[0] ?? path;
  return PUBLIC_AUTH_PATHS.has(cleanPath);
}

function mergeHeaders(base: Record<string, string>, extra?: HeadersInit): Record<string, string> {
  if (!extra) return base;
  const merged = new Headers(base);
  new Headers(extra).forEach((value, key) => {
    merged.set(key, value);
  });
  return Object.fromEntries(merged.entries());
}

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
    } else if (
      detail &&
      typeof detail === "object" &&
      "message" in detail &&
      typeof detail.message === "string"
    ) {
      message = detail.message;
    }
  } catch {
    // тело не JSON — оставляем сообщение по статусу
  }

  return new ApiError(response.status, message, issues, payload);
}

async function performFetch(
  method: string,
  path: string,
  options: RequestOptions,
  attachBearer: boolean,
): Promise<Response> {
  const { body, headers, ...rest } = options;
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
  const accessToken = attachBearer ? getAccessToken() : null;

  const baseHeaders: Record<string, string> = {
    Accept: "application/json",
    ...(body !== undefined && !isFormData ? { "Content-Type": "application/json" } : {}),
    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
  };

  return fetch(`${env.apiBaseUrl}${path}`, {
    ...rest,
    method,
    headers: mergeHeaders(baseHeaders, headers),
    body: isFormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
  });
}

async function executeRefresh(
  refreshToken: string,
  rememberMe: boolean,
  generation: number,
): Promise<AuthTokenResponse> {
  try {
    const response = await performFetch(
      "POST",
      endpoints.auth.refresh,
      {
        body: { refresh_token: refreshToken } satisfies AuthRefreshRequest,
      },
      false,
    );

    if (!response.ok) {
      throw await toApiError(response);
    }

    const data = (await response.json()) as AuthTokenResponse;
    if (getAuthSessionGeneration() === generation) {
      setAuthTokens({
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        rememberMe,
      });
    }
    return data;
  } catch (error) {
    if (getAuthSessionGeneration() === generation) {
      clearAuthTokens();
      notifyUnauthorized();
    }
    throw error;
  }
}

/**
 * Single-flight обновление пары токенов по refresh_token.
 * Параллельные 401 разделяют один общий запрос, чтобы не сработала reuse-detection на сервере.
 */
export async function refreshAuthSession(): Promise<AuthTokenResponse> {
  if (inFlightRefresh) {
    return inFlightRefresh;
  }

  const refreshToken = getRefreshToken();
  if (!refreshToken) {
    clearAuthTokens();
    notifyUnauthorized();
    throw new ApiError(401, "Сессия истекла");
  }

  const generation = getAuthSessionGeneration();
  const rememberMe = getRememberMe();

  const refreshPromise = executeRefresh(refreshToken, rememberMe, generation).finally(() => {
    if (inFlightRefresh === refreshPromise) {
      inFlightRefresh = null;
    }
  });

  inFlightRefresh = refreshPromise;
  return refreshPromise;
}

async function request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
  const isPublic = isPublicAuthPath(path);
  const usedAccessToken = isPublic ? null : getAccessToken();

  let response = await performFetch(method, path, options, !isPublic);

  if (response.status === 401 && !isPublic) {
    const refreshToken = getRefreshToken();
    if (!refreshToken) {
      clearAuthTokens();
      notifyUnauthorized();
      throw await toApiError(response);
    }

    const currentAccessToken = getAccessToken();
    if (currentAccessToken && currentAccessToken !== usedAccessToken) {
      response = await performFetch(method, path, options, true);
    } else {
      await refreshAuthSession();
      response = await performFetch(method, path, options, true);
    }
  }

  if (!response.ok) {
    throw await toApiError(response);
  }

  if (response.status === 204) {
    // 204 No Content: тело отсутствует по контракту
    return undefined as T;
  }

  return (await response.json()) as T;
}

/** Бинарный ответ (например, .xlsx): тело + имя файла из Content-Disposition. */
export type DownloadedFile = {
  blob: Blob;
  fileName: string | null;
};

async function requestFile(
  method: string,
  path: string,
  options: RequestOptions = {},
): Promise<DownloadedFile> {
  const isPublic = isPublicAuthPath(path);
  const usedAccessToken = isPublic ? null : getAccessToken();

  let response = await performFetch(method, path, options, !isPublic);

  if (response.status === 401 && !isPublic) {
    const refreshToken = getRefreshToken();
    if (!refreshToken) {
      clearAuthTokens();
      notifyUnauthorized();
      throw await toApiError(response);
    }

    const currentAccessToken = getAccessToken();
    if (currentAccessToken && currentAccessToken !== usedAccessToken) {
      response = await performFetch(method, path, options, true);
    } else {
      await refreshAuthSession();
      response = await performFetch(method, path, options, true);
    }
  }

  if (!response.ok) {
    throw await toApiError(response);
  }

  const disposition = response.headers.get("Content-Disposition") ?? "";
  const utfMatch = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  const plainMatch = /filename="?([^";]+)"?/i.exec(disposition);
  const rawName = utfMatch?.[1] ?? plainMatch?.[1] ?? null;
  let fileName: string | null = null;
  if (rawName) {
    try {
      fileName = decodeURIComponent(rawName.trim());
    } catch {
      fileName = rawName.trim();
    }
  }

  return { blob: await response.blob(), fileName };
}

/** Тонкая обёртка над fetch. Компоненты и хуки ходят только через неё. */
export const api = {
  get: <T>(path: string, options?: RequestOptions) => request<T>("GET", path, options),
  getBlob: (path: string, options?: RequestOptions) => requestFile("GET", path, options),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("POST", path, { ...options, body }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("PATCH", path, { ...options, body }),
  put: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("PUT", path, { ...options, body }),
  delete: <T>(path: string, options?: RequestOptions) => request<T>("DELETE", path, options),
};
