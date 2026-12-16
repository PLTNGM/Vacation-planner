/** Проверяет, что значение не равно null и undefined. */
export function isDefined<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined;
}

/** Гарантирует исчерпывающую проверку ветвлений в TypeScript. */
export function assertNever(value: never, message?: string): never {
  throw new Error(message ?? `Неожиданное значение: ${String(value)}`);
}
