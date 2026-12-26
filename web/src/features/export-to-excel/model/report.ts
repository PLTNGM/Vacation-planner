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
