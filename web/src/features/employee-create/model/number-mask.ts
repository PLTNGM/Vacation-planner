export type DaysMaskOptions = {
  /** Сколько цифр допускаем в целой части (норма отпуска — 1–2 цифры). */
  maxIntegerDigits: number;
  /** Разрешить один знак после запятой (остаток прошлых лет: 4,5). */
  allowFraction?: boolean;
};

/**
 * Маска для полей «Нормы отпуска» (A2): только цифры, не длиннее типичной нормы,
 * для остатка прошлых лет — ещё один знак после запятой (точка превращается в запятую).
 */
export function maskDaysInput(raw: string, options: DaysMaskOptions): string {
  const { maxIntegerDigits, allowFraction = false } = options;
  const normalized = raw.replace(/\./g, ",");

  if (!allowFraction) {
    return normalized.replace(/\D/g, "").slice(0, maxIntegerDigits);
  }

  const [integerPart = "", ...rest] = normalized.replace(/[^\d,]/g, "").split(",");
  const integer = integerPart.slice(0, maxIntegerDigits);
  if (rest.length === 0) return integer;

  const fraction = rest.join("").slice(0, 1);
  return `${integer},${fraction}`;
}

/**
 * Маска для целых корректировок остатка отпуска: допускает опциональный ведущий минус и цифры.
 */
export function maskSignedIntegerInput(raw: string, maxDigits = 3): string {
  const trimmed = raw.trimStart();
  const isNegative = trimmed.startsWith("-");
  const digits = trimmed.replace(/\D/g, "").slice(0, maxDigits);
  return isNegative ? `-${digits}` : digits;
}
