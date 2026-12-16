/**
 * Предпросмотр массового импорта сотрудников (A3). Файл ещё не загружается
 * на backend — цифры и ошибочные строки повторяют макет FigCraft.
 */

export type ImportMode = "add" | "update" | "merge";

export type ImportErrorRow = {
  /** Номер строки в файле (шапка не считается). */
  row: number;
  fullName: string;
  personnelNumber: string | null;
  problem: string;
};

export type ImportModeOption = {
  value: ImportMode;
  label: string;
};

export type ImportPreview = {
  fileName: string;
  fileMeta: string;
  totalRows: number;
  newRows: number;
  updatedRows: number;
  errorRows: number;
  errors: ImportErrorRow[];
};

export const mockImportPreview: ImportPreview = {
  fileName: "Сотрудники_2027.xlsx",
  fileMeta: "248 строк · 18 КБ",
  totalRows: 248,
  newRows: 21,
  updatedRows: 218,
  errorRows: 9,
  errors: [
    {
      row: 12,
      fullName: "Иванов Пётр",
      personnelNumber: "004213",
      problem: "Дубль табельного номера",
    },
    {
      row: 27,
      fullName: "Смирнова Ольга",
      personnelNumber: "004251",
      problem: "E-mail уже используется",
    },
    {
      row: 41,
      fullName: "Кузнецов Илья",
      personnelNumber: null,
      problem: "Не заполнено ФИО",
    },
    {
      row: 58,
      fullName: "Петрова Анна",
      personnelNumber: "004218",
      problem: "Норма отпуска: 0 дней",
    },
    {
      row: 63,
      fullName: "Волков Павел",
      personnelNumber: "004267",
      problem: "Подразделение не найдено",
    },
    {
      row: 77,
      fullName: "Фёдорова Мария",
      personnelNumber: "004239",
      problem: "Дата приёма вне диапазона",
    },
    {
      row: 84,
      fullName: "Орлов Денис",
      personnelNumber: "004301",
      problem: "Дубль e-mail",
    },
    {
      row: 96,
      fullName: "Белов Артём",
      personnelNumber: null,
      problem: "Не указан табельный номер",
    },
    {
      row: 103,
      fullName: "Гусева Ирина",
      personnelNumber: "004322",
      problem: "Норма дополнительного: не число",
    },
  ],
};

export const mockImportModes: ImportModeOption[] = [
  { value: "add", label: "Добавить новых" },
  { value: "update", label: "Обновить существующих" },
  { value: "merge", label: "Добавить и обновить" },
];
