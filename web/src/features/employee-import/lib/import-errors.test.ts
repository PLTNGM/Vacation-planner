import { describe, expect, it } from "vitest";

import { ApiError } from "@/shared/api/errors";

import {
  describeImportConfirmError,
  describeImportPreviewError,
  resolveConflictImportId,
} from "./import-errors";

describe("employee import errors", () => {
  it("объясняет ошибки предпросмотра 413/422/403 и сеть", () => {
    expect(describeImportPreviewError(new ApiError(413, "too large"))).toBe(
      "Файл больше 5 МБ — уменьшите его и загрузите снова.",
    );
    expect(describeImportPreviewError(new ApiError(422, "Нет колонки Фамилия"))).toBe(
      "Нет колонки Фамилия",
    );
    expect(describeImportPreviewError(new ApiError(403, "forbidden"))).toBe(
      "Недостаточно прав для импорта сотрудников.",
    );
    expect(describeImportPreviewError(new Error("network"))).toBe(
      "Не удалось загрузить и проверить файл. Попробуйте ещё раз.",
    );
  });

  it("объясняет ошибки подтверждения 404/409 и достаёт import_id из 409", () => {
    expect(describeImportConfirmError(new ApiError(404, "not found"))).toBe(
      "Сессия импорта не найдена. Загрузите файл заново.",
    );
    expect(
      describeImportConfirmError(new ApiError(409, "Импорт #7 завершился с ошибкой")),
    ).toBe("Импорт #7 завершился с ошибкой");
    expect(
      resolveConflictImportId(
        new ApiError(409, "Импорт #7 завершился с ошибкой", [], {
          detail: "Импорт #7 завершился с ошибкой",
          import_id: 7,
        }),
      ),
    ).toBe(7);
    expect(resolveConflictImportId(new ApiError(409, "expired"))).toBeNull();
    expect(resolveConflictImportId(new ApiError(500, "error"))).toBeNull();
  });
});
