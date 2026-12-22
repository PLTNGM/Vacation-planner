/** Элемент ошибки валидации FastAPI: 422 → { detail: ValidationIssue[] }. */
export type ValidationIssue = {
  loc: Array<string | number>;
  msg: string;
  type: string;
};

export type ApiErrorDetail = {
  detail?: string | ValidationIssue[] | { message?: string; collisions?: unknown[] };
};

export class ApiError extends Error {
  readonly status: number;
  readonly issues: ValidationIssue[];
  readonly payload: unknown;

  constructor(status: number, message: string, issues: ValidationIssue[] = [], payload?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.issues = issues;
    this.payload = payload;
  }

  get isValidation(): boolean {
    return this.status === 422;
  }

  /** Карта «поле → сообщение» для формы (loc без префикса body/query). */
  fieldErrors(): Record<string, string> {
    const result: Record<string, string> = {};
    for (const issue of this.issues) {
      const field = issue.loc.filter((part) => part !== "body" && part !== "query").at(-1);
      if (typeof field === "string" && !result[field]) {
        result[field] = issue.msg;
      }
    }
    return result;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/** Выбирает из карты `fieldErrors()` только известные поля формы и признак наличия совпадений. */
export function pickFieldErrors<K extends string>(
  serverFields: Record<string, string>,
  keys: readonly K[],
): { mapped: Partial<Record<K, string>>; hasAny: boolean } {
  const mapped: Partial<Record<K, string>> = {};
  let hasAny = false;
  for (const key of keys) {
    const message = serverFields[key];
    if (message) {
      mapped[key] = message;
      hasAny = true;
    }
  }
  return { mapped, hasAny };
}

/** Единообразная обработка ошибок мутаций форм: 422 по полям, иначе общая ошибка формы. */
export function applyFormApiError(
  error: unknown,
  {
    fallbackMessage,
    onFieldErrors,
    onFormError,
  }: {
    fallbackMessage: string;
    onFieldErrors: (fieldErrors: Record<string, string>) => boolean;
    onFormError: (message: string) => void;
  },
): void {
  if (!isApiError(error)) {
    onFormError(fallbackMessage);
    return;
  }
  if (error.isValidation) {
    const handled = onFieldErrors(error.fieldErrors());
    if (!handled) {
      onFormError(error.message);
    }
    return;
  }
  onFormError(error.message);
}
