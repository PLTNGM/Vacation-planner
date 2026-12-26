import type { ExportJournalEntryResponse, ReportTemplateCode } from "@/entities/report";
import type {
  ControlGroupListItemResponse,
  EmployeeResponse,
  VacationRequestPeriodResponse,
  VacationRequestResponse,
  VacationRequestStatus,
} from "@/shared/api/types";
import { formatDateRu, formatDateShort } from "@/shared/lib/date";

export type ReportStatusFilter = "approved" | "approved_pending";

export const REPORT_STATUS_OPTIONS: {
  value: ReportStatusFilter;
  label: string;
}[] = [
  { value: "approved", label: "Только согласованные" },
  { value: "approved_pending", label: "Согласованные и на согласовании" },
];

export const REPORT_TEMPLATES = [
  {
    value: "1c-zup-3.1",
    label: "1С: ЗУП 3.1",
    description: "Плоский график и лист «Сводка»",
  },
  {
    value: "t-7",
    label: "Унифицированная форма № Т-7",
    description: "Печатная форма «График отпусков»",
  },
] as const satisfies readonly {
  value: ReportTemplateCode;
  label: string;
  description: string;
}[];

export const DEFAULT_REPORT_TEMPLATE: ReportTemplateCode = REPORT_TEMPLATES[0].value;

export type ReportFilters = {
  year: number;
  department: string;
  controlGroupId: number | null;
  statusFilter: ReportStatusFilter;
  template: ReportTemplateCode;
};

export const DEFAULT_REPORT_FILTERS: Omit<ReportFilters, "year"> = {
  department: "",
  controlGroupId: null,
  statusFilter: "approved",
  template: DEFAULT_REPORT_TEMPLATE,
};

export type ReportRow = {
  request: VacationRequestResponse;
  period: VacationRequestPeriodResponse;
  employee: EmployeeResponse;
};

export type ReportDataset = {
  /** Строки выгрузки с учётом выбранных фильтров и статусов. */
  rows: ReportRow[];
  /** Все заявки года, прошедшие фильтры сотрудников/группы/подразделения. */
  scopedRequests: ReportRow[];
  pendingRows: ReportRow[];
  approvedCount: number;
  pendingCount: number;
  employeesCount: number;
  departmentsCount: number;
};

/**
 * Эталонный формат листа «График отпусков» для шаблона 1С: ЗУП 3.1 (#120).
 * Порядок, заголовки и состав колонок синхронизированы с бэкендом
 * (`backend/src/services/vacation_schedule_xlsx.py`, issue #111).
 */
export const REPORT_1C_COLUMNS = [
  { key: "tabNumber", label: "Табельный номер", numeric: false },
  { key: "fullName", label: "ФИО", numeric: false },
  { key: "department", label: "Подразделение", numeric: false },
  { key: "position", label: "Должность", numeric: false },
  { key: "controlGroups", label: "Контрольные группы (роли)", numeric: false },
  { key: "vacationType", label: "Вид отпуска", numeric: false },
  { key: "startDate", label: "Дата начала", numeric: false },
  { key: "endDate", label: "Дата окончания", numeric: false },
  { key: "calendarDays", label: "Календарных дней", numeric: true },
  { key: "vacationDays", label: "Списываемых дней", numeric: true },
  { key: "excludedHolidays", label: "Исключено праздников", numeric: true },
  { key: "requestStatus", label: "Статус заявки", numeric: false },
  { key: "employeeStatus", label: "Статус сотрудника", numeric: false },
  { key: "comment", label: "Комментарий", numeric: false },
] as const;

export type Report1cColumnKey = (typeof REPORT_1C_COLUMNS)[number]["key"];

export const REPORT_1C_VACATION_TYPE = "Ежегодный оплачиваемый";

/** Подписи статусов заявок в выгрузке для 1С (совпадают с бэкендом). */
export const REPORT_1C_REQUEST_STATUS_LABELS: Readonly<Record<string, string>> = {
  draft: "Черновик",
  pending: "На согласовании",
  revision: "На доработке",
  approved: "Согласована",
  rejected: "Отклонена",
  withdrawn: "Отозвана",
  cancelled: "Отменена",
};

export function report1cStatusLabel(status: string): string {
  return REPORT_1C_REQUEST_STATUS_LABELS[status] ?? status;
}

export type Report1cGroupMembership = {
  name: string;
  roles: readonly string[];
};

export type Report1cGroupMembershipMap = ReadonlyMap<
  number,
  readonly Report1cGroupMembership[]
>;

/** Сериализует активные контрольные группы и роли в формат 1С: «Группа 1 (Роль 1, Роль 2); Группа 2 (Роль 3)». */
export function serializeReport1cGroups(
  memberships: readonly Report1cGroupMembership[],
): string {
  return [...memberships]
    .sort((left, right) => compareText(left.name.toLowerCase(), right.name.toLowerCase()))
    .map((membership) => {
      const roles = [...membership.roles].sort((left, right) =>
        compareText(left.toLowerCase(), right.toLowerCase()),
      );
      return roles.length > 0
        ? `${membership.name} (${roles.join(", ")})`
        : membership.name;
    })
    .join("; ");
}

export type Report1cRow = {
  key: string;
  row: ReportRow;
  tabNumber: string;
  fullName: string;
  department: string;
  position: string;
  controlGroups: string;
  vacationType: string;
  startDate: string;
  endDate: string;
  calendarDays: number;
  vacationDays: number;
  excludedHolidays: number;
  requestStatus: string;
  employeeStatus: string;
  comment: string;
};

/** Строит строки листа «График отпусков» в формате 1С: ЗУП 3.1 по строкам выгрузки. */
export function buildReport1cRows(
  rows: readonly ReportRow[],
  groupMemberships?: Report1cGroupMembershipMap,
): Report1cRow[] {
  return rows.map(({ request, period, employee }) => ({
    key: `${request.id}-${period.id}`,
    row: { request, period, employee },
    tabNumber: employee.tab_number?.trim() ?? "",
    fullName: employee.full_name,
    department: employee.department?.trim() ?? "",
    position: employee.position?.trim() ?? "",
    controlGroups: serializeReport1cGroups(groupMemberships?.get(employee.id) ?? []),
    vacationType: REPORT_1C_VACATION_TYPE,
    startDate: formatDateShort(period.start_date),
    endDate: formatDateShort(period.end_date),
    calendarDays: period.calendar_days,
    vacationDays: period.vacation_days,
    excludedHolidays: period.excluded_holidays,
    requestStatus: report1cStatusLabel(request.status),
    employeeStatus: employee.is_active ? "Активен" : "В архиве",
    comment: request.comment?.trim() ?? "",
  }));
}

export type Report1cFormatIssueField = "tabNumber" | "department" | "position";

export type Report1cFormatIssue = {
  rowKey: string;
  employeeName: string;
  field: Report1cFormatIssueField;
  fieldLabel: string;
};

export type Report1cFormatCheckItem = {
  id: "structure" | "hr" | "periods" | "statuses";
  label: string;
  status: "ok" | "warning";
  detail: string;
};

export type Report1cFormatCheck = {
  columnsCount: number;
  sheets: readonly string[];
  rowsCount: number;
  issues: readonly Report1cFormatIssue[];
  issuesCount: number;
  isOk: boolean;
  checks: readonly Report1cFormatCheckItem[];
};

const REPORT_1C_HR_FIELDS: readonly {
  field: Report1cFormatIssueField;
  label: string;
  value: (row: Report1cRow) => string;
}[] = [
  { field: "tabNumber", label: "табельный номер", value: (row) => row.tabNumber },
  { field: "department", label: "подразделение", value: (row) => row.department },
  { field: "position", label: "должность", value: (row) => row.position },
];

/**
 * Локальная сверка данных с эталонным форматом 1С: ЗУП 3.1 (#120).
 * Пока бэкенд не отдаёт серверную проверку (issue #111), проверка считается на клиенте.
 */
export function buildReport1cFormatCheck(
  rows: readonly Report1cRow[],
): Report1cFormatCheck {
  const issues: Report1cFormatIssue[] = [];
  for (const row of rows) {
    for (const field of REPORT_1C_HR_FIELDS) {
      if (!field.value(row)) {
        issues.push({
          rowKey: row.key,
          employeeName: row.fullName,
          field: field.field,
          fieldLabel: field.label,
        });
      }
    }
  }

  const hrCounts = REPORT_1C_HR_FIELDS.map((field) => ({
    label: field.label,
    count: issues.filter((issue) => issue.field === field.field).length,
  })).filter((item) => item.count > 0);
  const hrStatus = issues.length > 0 ? "warning" : "ok";

  const badPeriods = rows.filter(
    (row) =>
      !row.startDate ||
      !row.endDate ||
      row.calendarDays <= 0 ||
      row.vacationDays < 0 ||
      row.excludedHolidays < 0,
  );

  const unknownStatuses = Array.from(
    new Set(
      rows
        .filter((row) => !(row.row.request.status in REPORT_1C_REQUEST_STATUS_LABELS))
        .map((row) => row.row.request.status),
    ),
  );

  const checks: Report1cFormatCheckItem[] = [
    {
      id: "structure",
      label: "Структура и заголовки",
      status: "ok",
      detail: `Лист «График отпусков»: ${REPORT_1C_COLUMNS.length} колонок в порядке шаблона · лист «Сводка»`,
    },
    {
      id: "hr",
      label: "Кадровые поля",
      status: hrStatus,
      detail:
        hrCounts.length > 0
          ? `Не заполнено: ${hrCounts.map((item) => `${item.label} — ${item.count}`).join(", ")}`
          : "Табельный номер, подразделение и должность заполнены у всех строк",
    },
    {
      id: "periods",
      label: "Периоды и дни",
      status: badPeriods.length > 0 ? "warning" : "ok",
      detail:
        badPeriods.length > 0
          ? `Проверьте ${badPeriods.length} строк с некорректными датами или днями`
          : "Даты в формате ДД.ММ.ГГГГ, дни — целые числа",
    },
    {
      id: "statuses",
      label: "Статусы и вид отпуска",
      status: unknownStatuses.length > 0 ? "warning" : "ok",
      detail:
        unknownStatuses.length > 0
          ? `Неизвестный статус заявки: ${unknownStatuses.join(", ")}`
          : `Вид отпуска «${REPORT_1C_VACATION_TYPE}» · статусы переводятся в подписи 1С`,
    },
  ];

  return {
    columnsCount: REPORT_1C_COLUMNS.length,
    sheets: ["График отпусков", "Сводка"],
    rowsCount: rows.length,
    issues,
    issuesCount: issues.length,
    isOk: checks.every((check) => check.status === "ok"),
    checks,
  };
}

export function statusesForFilter(
  filter: string,
): VacationRequestStatus[] {
  if (filter === "approved") return ["approved"];
  if (filter === "approved_pending") return ["approved", "pending"];
  const known = new Set<VacationRequestStatus>(["pending", "approved", "rejected", "cancelled"]);
  const parsed = filter
    .split(",")
    .map((item) => item.trim())
    .filter((item): item is VacationRequestStatus => known.has(item as VacationRequestStatus));
  return parsed.length > 0 ? parsed : ["approved"];
}

export function reportStatusCodeLabel(status: string): string {
  const labels: Record<string, string> = {
    draft: "Черновик",
    pending: "На согласовании",
    revision: "На доработке",
    approved: "Согласован",
    rejected: "Отклонён",
    withdrawn: "Отозван",
    cancelled: "Отменён",
  };
  return labels[status] ?? status;
}

function normalize(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function compareText(left: string, right: string): number {
  const result = left.localeCompare(right, "ru");
  return result !== 0 ? result : left < right ? -1 : left > right ? 1 : 0;
}

/** Формирует строки предпросмотра по тем же правилам, что и Excel-выгрузка. */
export function buildReportDataset(params: {
  year: number;
  employees: readonly EmployeeResponse[];
  requests: readonly VacationRequestResponse[];
  filters: ReportFilters;
  groupMemberIds?: ReadonlySet<number> | null;
}): ReportDataset {
  const { year, employees, requests, filters, groupMemberIds } = params;
  const employeeById = new Map(employees.map((employee) => [employee.id, employee]));
  const departmentFilter = normalize(filters.department);

  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const scopedRequests: ReportRow[] = [];

  for (const request of requests) {
    const employee = employeeById.get(request.employee_id);
    if (!employee) continue;
    if (departmentFilter && normalize(employee.department) !== departmentFilter) continue;
    if (filters.controlGroupId != null) {
      if (!groupMemberIds || !groupMemberIds.has(employee.id)) continue;
    }
    for (const period of request.periods) {
      if (period.start_date > yearEnd || period.end_date < yearStart) continue;
      scopedRequests.push({ request, period, employee });
    }
  }

  const sortRows = (left: ReportRow, right: ReportRow): number => {
    const leftDept = left.employee.department?.trim() ?? "";
    const rightDept = right.employee.department?.trim() ?? "";
    if (leftDept !== rightDept) {
      if (!leftDept) return 1;
      if (!rightDept) return -1;
      return compareText(leftDept, rightDept);
    }
    const byLastName = compareText(left.employee.last_name, right.employee.last_name);
    if (byLastName !== 0) return byLastName;
    const byFirstName = compareText(left.employee.first_name, right.employee.first_name);
    if (byFirstName !== 0) return byFirstName;
    const byMiddle = compareText(
      left.employee.middle_name ?? "",
      right.employee.middle_name ?? "",
    );
    if (byMiddle !== 0) return byMiddle;
    if (left.employee.id !== right.employee.id) return left.employee.id - right.employee.id;
    if (left.period.start_date !== right.period.start_date) {
      return left.period.start_date < right.period.start_date ? -1 : 1;
    }
    if (left.request.id !== right.request.id) return left.request.id - right.request.id;
    return left.period.id - right.period.id;
  };

  scopedRequests.sort(sortRows);
  const pendingRows = scopedRequests.filter((row) => row.request.status === "pending");
  const allowedStatuses = new Set(statusesForFilter(filters.statusFilter));
  const rows = scopedRequests.filter((row) => allowedStatuses.has(row.request.status));

  const employeeIds = new Set(rows.map((row) => row.employee.id));
  const departmentNames = new Set(
    rows
      .map((row) => row.employee.department?.trim())
      .filter((value): value is string => Boolean(value)),
  );

  return {
    rows,
    scopedRequests,
    pendingRows,
    approvedCount: scopedRequests.filter((row) => row.request.status === "approved").length,
    pendingCount: pendingRows.length,
    employeesCount: employeeIds.size,
    departmentsCount: departmentNames.size,
  };
}

export function formatPeriodShort(startDate: string, endDate: string): string {
  const start = formatDateShort(startDate);
  const end = formatDateShort(endDate);
  if (startDate.slice(0, 4) === endDate.slice(0, 4)) {
    return `${start.slice(0, 5)}–${end}`;
  }
  return `${start}–${end}`;
}

export function formatEmployeeInitials(employee: EmployeeResponse): string {
  const first = employee.first_name.trim().charAt(0);
  const middle = employee.middle_name?.trim().charAt(0) ?? "";
  const initials = `${first ? `${first}.` : ""}${middle ? `${middle}.` : ""}`;
  return `${employee.last_name}${initials ? ` ${initials}` : ""}`;
}

export function formatEmployeeFullInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return fullName;
  const [last, first, middle] = parts;
  return `${last} ${first ? `${first.charAt(0)}.` : ""}${
    middle ? `${middle.charAt(0)}.` : ""
  }`;
}

export function formatReportDate(isoDate: string): string {
  return formatDateShort(isoDate);
}

export function formatJournalDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const months = [
    "января",
    "февраля",
    "марта",
    "апреля",
    "мая",
    "июня",
    "июля",
    "августа",
    "сентября",
    "октября",
    "ноября",
    "декабря",
  ];
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}, ${hours}:${minutes}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} КБ`;
  return `${(kb / 1024).toFixed(1)} МБ`;
}

export type ExportJournalEntry = {
  id: string;
  createdAt: string;
  userName: string;
  year: number;
  department: string;
  controlGroupId: number | null;
  controlGroupName: string;
  statusFilter: string;
  template: string;
  fileName: string;
  fileSize: number;
  downloadUrl: string | null;
};

/** Преобразует запись серверного журнала (R6) в модель UI. */
export function mapServerJournalEntry(entry: ExportJournalEntryResponse): ExportJournalEntry {
  return {
    id: String(entry.id),
    createdAt: entry.created_at,
    userName: entry.user_name,
    year: entry.year,
    department: entry.department ?? "",
    controlGroupId: entry.control_group_id,
    controlGroupName: entry.control_group_name ?? "Все группы",
    statusFilter: entry.status_filter,
    template: entry.template,
    fileName: entry.file_name,
    fileSize: entry.file_size,
    downloadUrl: entry.download_url,
  };
}

export function buildReportQueryString(filters: ReportFilters): string {
  const params = new URLSearchParams();
  params.set("year", String(filters.year));
  if (filters.department.trim()) params.set("department", filters.department.trim());
  if (filters.controlGroupId != null) {
    params.set("control_group_id", String(filters.controlGroupId));
  }
  params.set("status", filters.statusFilter);
  params.set("template", filters.template);
  return params.toString();
}

export function parseReportFilters(
  searchParams: URLSearchParams,
  fallbackYear: number,
): ReportFilters {
  const yearRaw = Number(searchParams.get("year"));
  const year =
    Number.isInteger(yearRaw) && yearRaw >= 1900 && yearRaw <= 2100
      ? yearRaw
      : fallbackYear;
  const groupRaw = Number(searchParams.get("control_group_id"));
  const controlGroupId =
    Number.isInteger(groupRaw) && groupRaw >= 1 ? groupRaw : null;
  const statusRaw = searchParams.get("status");
  const statusFilter: ReportStatusFilter =
    statusRaw === "approved_pending" ? "approved_pending" : "approved";
  const template = normalizeReportTemplate(searchParams.get("template"));
  return {
    year,
    department: (searchParams.get("department") ?? "").trim(),
    controlGroupId,
    statusFilter,
    template,
  };
}

/** Приводит код шаблона из URL или журнала (включая человекочитаемые подписи бэкенда) к коду API. */
export function normalizeReportTemplate(
  value: string | null | undefined,
): ReportTemplateCode {
  const normalized = (value ?? "").trim().toLowerCase();
  if (!normalized) return DEFAULT_REPORT_TEMPLATE;
  if (
    normalized === "t-7" ||
    normalized === "t7" ||
    normalized.includes("т-7") ||
    normalized.includes("т 7") ||
    normalized.includes("унифицированная")
  ) {
    return "t-7";
  }
  if (
    normalized === "1c-zup-3.1" ||
    normalized.includes("1с") ||
    normalized.includes("зуп")
  ) {
    return "1c-zup-3.1";
  }
  return DEFAULT_REPORT_TEMPLATE;
}

/** Имя файла на случай, если сервер не прислал Content-Disposition. */
export function defaultReportFileName(
  year: number,
  template: string,
): string {
  return normalizeReportTemplate(template) === "t-7"
    ? `vacation-schedule-t7-${year}.xlsx`
    : `vacation-schedule-${year}.xlsx`;
}

export function groupNameFor(
  filters: ReportFilters,
  groups: readonly ControlGroupListItemResponse[],
): string {
  if (filters.controlGroupId == null) return "Все группы";
  return (
    groups.find((group) => group.id === filters.controlGroupId)?.name ??
    `Группа №${filters.controlGroupId}`
  );
}

export function statusLabelFor(filter: string): string {
  const matched = REPORT_STATUS_OPTIONS.find((option) => option.value === filter);
  if (matched) return matched.label;
  const labels = filter
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map(reportStatusCodeLabel);
  return labels.length > 0 ? labels.join(", ") : "Только согласованные";
}

export function templateLabelFor(template: string): string {
  const matched = REPORT_TEMPLATES.find((item) => item.value === template);
  if (matched) return matched.label;
  const normalized = template.trim().toLowerCase();
  if (
    normalized.includes("т-7") ||
    normalized.includes("т 7") ||
    normalized.includes("унифицированная")
  ) {
    return REPORT_TEMPLATES[1].label;
  }
  if (normalized.includes("1с") || normalized.includes("зуп")) {
    return REPORT_TEMPLATES[0].label;
  }
  return template;
}

export function templateDescriptionFor(template: string): string {
  const normalized = normalizeReportTemplate(template);
  return (
    REPORT_TEMPLATES.find((item) => item.value === normalized)?.description ?? ""
  );
}

export function formatReportGeneratedAt(iso: string): string {
  return formatJournalDate(iso);
}

export function formatPendingDateRange(row: ReportRow): string {
  return `${formatDateRu(row.period.start_date)} — ${formatDateRu(row.period.end_date)}`;
}
