const ruNumberFormatter = new Intl.NumberFormat("ru-RU", {
  maximumFractionDigits: 2,
});

/** Выбирает форму слова для русского числительного: [1, 2-4, 5-0]. */
export function pluralize(count: number, forms: [string, string, string]): string {
  const abs = Math.abs(Math.trunc(count));
  const mod100 = abs % 100;
  const mod10 = abs % 10;

  if (mod100 >= 11 && mod100 <= 14) return forms[2];
  if (mod10 === 1) return forms[0];
  if (mod10 >= 2 && mod10 <= 4) return forms[1];
  return forms[2];
}

/** Форматирует число в русской локали (разделители тысяч, запятая для дроби). */
export function formatNumber(value: number): string {
  return ruNumberFormatter.format(value);
}

/** Склоняет слово «день» для целых и дробных значений («день», «дня», «дней»). */
export function daysWord(value: number): string {
  return Number.isInteger(value) ? pluralize(value, ["день", "дня", "дней"]) : "дня";
}

/** Форматирует количество дней с правильным склонением («28 дней», «4,5 дня»). */
export function formatDays(value: number): string {
  return `${formatNumber(value)} ${daysWord(value)}`;
}
