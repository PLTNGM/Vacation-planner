import { describe, expect, it, vi } from "vitest";

import { ApiError, applyFormApiError, pickFieldErrors } from "./errors";

describe("errors form helpers", () => {
  it("pickFieldErrors выбирает только известные поля формы", () => {
    const result = pickFieldErrors(
      { name: "Слишком короткое", extra: "Неизвестное" },
      ["name", "description"] as const,
    );
    expect(result).toEqual({
      mapped: { name: "Слишком короткое" },
      hasAny: true,
    });
  });

  it("applyFormApiError маппит 422 ошибки полей, 409 и неизвестные ошибки", () => {
    const onFieldErrors = vi.fn(() => true);
    const onFormError = vi.fn();

    const validationErr = new ApiError(422, "Validation error", [
      { loc: ["body", "email"], msg: "Неверный e-mail", type: "value_error" },
    ]);
    applyFormApiError(validationErr, {
      fallbackMessage: "Ошибка",
      onFieldErrors,
      onFormError,
    });
    expect(onFieldErrors).toHaveBeenCalledWith({ email: "Неверный e-mail" });
    expect(onFormError).not.toHaveBeenCalled();

    const onFieldErrorsEmpty = vi.fn(() => false);
    applyFormApiError(validationErr, {
      fallbackMessage: "Ошибка",
      onFieldErrors: onFieldErrorsEmpty,
      onFormError,
    });
    expect(onFormError).toHaveBeenCalledWith("Validation error");

    onFormError.mockClear();
    applyFormApiError(new ApiError(409, "Уже существует"), {
      fallbackMessage: "Ошибка",
      onFieldErrors,
      onFormError,
    });
    expect(onFormError).toHaveBeenCalledWith("Уже существует");

    onFormError.mockClear();
    applyFormApiError(new Error("Network"), {
      fallbackMessage: "Не удалось сохранить",
      onFieldErrors,
      onFormError,
    });
    expect(onFormError).toHaveBeenCalledWith("Не удалось сохранить");
  });
});
