/** Элемент ошибки валидации FastAPI: 422 → { detail: ValidationIssue[] }. */
export type ValidationIssue = {
  loc: Array<string | number>;
  msg: string;
  type: string;
};

export type ApiErrorDetail = {
  detail?: string | ValidationIssue[];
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
