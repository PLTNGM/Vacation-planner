/**
 * Маска ввода даты в формате ДД.ММ.ГГГГ.
 * Сохраняет удаление хвостовой точки через Backspace, чтобы курсор не застревал.
 */
export function maskDateInput(raw: string, previous = ""): string {
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  if (digits.length === 0) return "";
  if (digits.length === 1) return digits;

  const day = digits.slice(0, 2);
  if (digits.length === 2) {
    return previous === `${day}.` ? day : `${day}.`;
  }

  const month = digits.slice(2, 4);
  if (digits.length === 3) {
    return `${day}.${month}`;
  }
  if (digits.length === 4) {
    const formatted = `${day}.${month}`;
    return previous === `${formatted}.` ? formatted : `${formatted}.`;
  }

  const year = digits.slice(4, 8);
  return `${day}.${month}.${year}`;
}
