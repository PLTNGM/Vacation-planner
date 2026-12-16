const AVATAR_CLASSES = ["bg-avatar-1", "bg-avatar-3", "bg-avatar-2", "bg-avatar-4"] as const;

/** Вычисляет инициалы сотрудника по фамилии и имени (или полному ФИО). */
export function initialsOf(lastName: string, firstName: string, fullName?: string): string {
  const firstChar = firstName.trim().charAt(0);
  const lastChar = lastName.trim().charAt(0);
  if (firstChar && lastChar) {
    return `${firstChar}${lastChar}`.toUpperCase();
  }
  const parts = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[1].charAt(0)}${parts[0].charAt(0)}`.toUpperCase();
  }
  return (parts[0] ?? "").slice(0, 2).toUpperCase();
}

/** Возвращает детерминированный CSS-класс фона аватара по индексу строки. */
export function avatarClassFor(index: number): string {
  return AVATAR_CLASSES[index % AVATAR_CLASSES.length];
}

/** Возвращает цвет текста для класса фона аватара. */
export function avatarTextClassFor(avatarClass: string): string {
  return avatarClass === "bg-avatar-1" || avatarClass === "bg-avatar-2"
    ? "text-accent-ink"
    : "text-ink-soft";
}
