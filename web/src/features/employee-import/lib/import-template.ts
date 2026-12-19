/**
 * Шаблон импорта сотрудников (A3): колонки повторяют поля карточки A2,
 * файл отдаётся на клиенте, пока backend не формирует .xlsx.
 */
const TEMPLATE_COLUMNS = [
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
] as const;

export const IMPORT_TEMPLATE_NAME = "Шаблон_импорта_сотрудников.csv";

export function buildImportTemplateCsv(): string {
  return `\uFEFF${TEMPLATE_COLUMNS.join(";")}\r\n`;
}

/** Скачивание шаблона без сервера: blob + временная ссылка. */
export function downloadImportTemplate(): void {
  const blob = new Blob([buildImportTemplateCsv()], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = IMPORT_TEMPLATE_NAME;
  link.click();

  URL.revokeObjectURL(url);
}
