const REFRESH_TOKEN_STORAGE_KEY = "vacation-planner.auth.refresh_token";
const REMEMBER_ME_STORAGE_KEY = "vacation-planner.auth.remember_me";

let memoryAccessToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;
let authSessionGeneration = 0;

function getStorage(kind: "local" | "session"): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function removeAuthKeys(storage: Storage | null): void {
  if (!storage) return;
  storage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
  storage.removeItem(REMEMBER_ME_STORAGE_KEY);
}

/** Возвращает текущий access_token только из памяти процесса. */
export function getAccessToken(): string | null {
  return memoryAccessToken;
}

/** Возвращает refresh_token из localStorage (rememberMe) или sessionStorage. */
export function getRefreshToken(): string | null {
  const local = getStorage("local")?.getItem(REFRESH_TOKEN_STORAGE_KEY);
  if (local) return local;
  const session = getStorage("session")?.getItem(REFRESH_TOKEN_STORAGE_KEY);
  return session || null;
}

/** Определяет, выбран ли режим длительной сессии («Запомнить меня»). */
export function getRememberMe(): boolean {
  const local = getStorage("local");
  if (!local) return false;
  if (local.getItem(REMEMBER_ME_STORAGE_KEY) === "1") return true;
  return local.getItem(REFRESH_TOKEN_STORAGE_KEY) !== null;
}

/**
 * Сохраняет пару токенов: access_token — строго в памяти,
 * refresh_token и флаг режима — в localStorage или sessionStorage.
 */
export function setAuthTokens(params: {
  accessToken: string;
  refreshToken: string;
  rememberMe: boolean;
}): void {
  memoryAccessToken = params.accessToken;

  const local = getStorage("local");
  const session = getStorage("session");
  removeAuthKeys(local);
  removeAuthKeys(session);

  const target = params.rememberMe ? local : session;
  target?.setItem(REFRESH_TOKEN_STORAGE_KEY, params.refreshToken);
  target?.setItem(REMEMBER_ME_STORAGE_KEY, params.rememberMe ? "1" : "0");
}

/** Очищает access_token из памяти и refresh_token из обоих хранилищ. */
export function clearAuthTokens(): void {
  authSessionGeneration += 1;
  memoryAccessToken = null;
  removeAuthKeys(getStorage("local"));
  removeAuthKeys(getStorage("session"));
}

/** Текущее поколение сессии для защиты от гонки refresh vs logout. */
export function getAuthSessionGeneration(): number {
  return authSessionGeneration;
}

/** Регистрирует обработчик принудительного сброса сессии при провале авторизации. */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

/** Уведомляет приложение о потере валидной сессии. */
export function notifyUnauthorized(): void {
  unauthorizedHandler?.();
}

/** Сбрасывает клиентское состояние авторизации (используется в тестах). */
export function resetAuthClientState(): void {
  clearAuthTokens();
  unauthorizedHandler = null;
}
