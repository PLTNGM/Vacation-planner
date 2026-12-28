import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

export type SessionStateValidator<T> = (value: unknown) => value is T;

export type UseSessionStateOptions = {
  /** Не читать сохранённое значение при монтировании (например, при переходе по deep-link). */
  ignoreStored?: boolean;
};

function readSessionValue<T>(
  key: string,
  fallback: T,
  validate?: SessionStateValidator<T>,
): T {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (!validate) return parsed as T;
    return validate(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

/**
 * useState, который хранит значение в sessionStorage до закрытия вкладки.
 * Используется для фильтров, поиска и селектов, чтобы они не сбрасывались при переходах.
 */
export function useSessionState<T>(
  key: string,
  initialValue: T,
  validate?: SessionStateValidator<T>,
  options?: UseSessionStateOptions,
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() =>
    options?.ignoreStored ? initialValue : readSessionValue(key, initialValue, validate),
  );

  useEffect(() => {
    try {
      window.sessionStorage.setItem(key, JSON.stringify(value));
    } catch {
      // sessionStorage may be unavailable (private mode / quota) — state works in memory.
    }
  }, [key, value]);

  return [value, setValue];
}

export const isString = (value: unknown): value is string => typeof value === "string";

export const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

export const isInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value);

export const isOneOf =
  <T extends string | number>(...allowed: readonly T[]) =>
  (value: unknown): value is T =>
    (allowed as readonly unknown[]).includes(value);

export const isNullable =
  <T>(validator: SessionStateValidator<T>): SessionStateValidator<T | null> =>
  (value: unknown): value is T | null =>
    value === null || validator(value);

export const isNumberArray = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every(isNumber);
