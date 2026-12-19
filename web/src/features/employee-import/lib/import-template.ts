export const IMPORT_TEMPLATE_NAME = "Шаблон_импорта_сотрудников.csv";

const TEMPLATE_HEADERS = [
  "ФИО",
  "Табельный номер",
  "Подразделение",
  "Должность",
  "E-mail",
  "Дата приёма",
  "Основной отпуск",
  "Дополнительный отпуск",
  "НРД",
  "Остаток прошлых лет",
];

const TEMPLATE_EXAMPLE = [
  "Иванов Иван Иванович",
  "004200",
  "Разработка",
  "Инженер-программист",
  "i.ivanov@company.ru",
  "01.03.2024",
  "28",
  "0",
  "3",
  "2",
];

/** Скачивает CSV-шаблон (UTF-8 с BOM) для заполнения списка сотрудников. */
export function downloadImportTemplate(): void {
  const csv = [TEMPLATE_HEADERS.join(";"), TEMPLATE_EXAMPLE.join(";")].join("\r\n");
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = IMPORT_TEMPLATE_NAME;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
