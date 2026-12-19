import { describe, expect, it } from "vitest";

import { buildImportTemplateCsv } from "./import-template";

describe("buildImportTemplateCsv", () => {
  it("начинается с BOM, чтобы Excel читал кириллицу", () => {
    expect(buildImportTemplateCsv().startsWith("\uFEFF")).toBe(true);
  });

  it("содержит все колонки карточки сотрудника", () => {
    const header = buildImportTemplateCsv().replace("\uFEFF", "").split("\r\n")[0];

    expect(header?.split(";")).toEqual([
      "Табельный номер",
      "ФИО",
      "Подразделение",
      "Должность",
      "Руководитель",
      "Рабочий e-mail",
      "Дата приёма",
      "Основной отпуск, дней",
      "Дополнительный отпуск, дней",
      "За НРД, дней",
      "Остаток прошлых лет",
    ]);
  });
});
