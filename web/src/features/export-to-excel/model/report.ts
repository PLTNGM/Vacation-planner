import type { ExportJournalEntryResponse } from "@/entities/report";
import { isApiError } from "@/shared/api/errors";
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
  { value: "1c-zup-3.1", label: "1С: ЗУП 3.1" },
] as const;

export const DEFAULT_REPORT_TEMPLATE = REPORT_TEMPLATES[0].value;

export type ReportFilters = {
  year: number;
  department: string;
  controlGroupId: number | null;
  statusFilter: ReportStatusFilter;
  template: string;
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
  filter: ReportStatusFilter,
): VacationRequestStatus[] {
  return filter === "approved" ? ["approved"] : ["approved", "pending"];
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

export type ExportJournalSource = "server" | "local";

export type ExportJournalEntry = {
  id: string;
  createdAt: string;
  userName: string;
  year: number;
  department: string;
  controlGroupId: number | null;
  controlGroupName: string;
  statusFilter: ReportStatusFilter;
  template: string;
  fileName: string;
  fileSize: number;
  /** Откуда получена запись: серверный журнал или локальный fallback. */
  source: ExportJournalSource;
};

export const LOCAL_JOURNAL_NOTE =
  "Локальный журнал (временно): серверный журнал выгрузок ещё не подключён, записи хранятся только на этом устройстве.";

const JOURNAL_KEY = "vacation-planner:reports:export-journal";
const JOURNAL_LIMIT = 50;

export function readExportJournal(): ExportJournalEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(JOURNAL_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is Omit<ExportJournalEntry, "source"> =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as ExportJournalEntry).fileName === "string" &&
          typeof (item as ExportJournalEntry).createdAt === "string",
      )
      .map((item) => ({ ...item, source: "local" as const }));
  } catch {
    return [];
  }
}

export function appendExportJournal(
  entry: ExportJournalEntry,
): ExportJournalEntry[] {
  const current = readExportJournal();
  const normalized: ExportJournalEntry = { ...entry, source: "local" };
  const next = [normalized, ...current].slice(0, JOURNAL_LIMIT);
  try {
    window.localStorage.setItem(JOURNAL_KEY, JSON.stringify(next));
  } catch {
    // localStorage может быть недоступен — журнал остаётся в памяти страницы.
  }
  return next;
}

/** Преобразует запись серверного журнала (контракт R6) в модель UI. */
export function mapServerJournalEntry(entry: ExportJournalEntryResponse): ExportJournalEntry {
  return {
    id: String(entry.id),
    createdAt: entry.created_at,
    userName: entry.user_name,
    year: entry.year,
    department: entry.department ?? "",
    controlGroupId: entry.control_group_id,
    controlGroupName: entry.control_group_name ?? "Все группы",
    statusFilter:
      entry.status_filter === "approved_pending" ? "approved_pending" : "approved",
    template: entry.template,
    fileName: entry.file_name,
    fileSize: entry.file_size,
    source: "server",
  };
}

/**
 * Серверный журнал ещё не реализован (404/405/501 или сетевой сбой без ответа API) —
 * в этом случае показываем локальный fallback с явной пометкой.
 */
export function isExportJournalUnavailableError(error: unknown): boolean {
  if (!isApiError(error)) return true;
  return error.status === 404 || error.status === 405 || error.status === 501;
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
  const templateRaw = searchParams.get("template");
  const template = REPORT_TEMPLATES.some((item) => item.value === templateRaw)
    ? (templateRaw as string)
    : DEFAULT_REPORT_TEMPLATE;
  return {
    year,
    department: (searchParams.get("department") ?? "").trim(),
    controlGroupId,
    statusFilter,
    template,
  };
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

export function statusLabelFor(filter: ReportStatusFilter): string {
  return (
    REPORT_STATUS_OPTIONS.find((option) => option.value === filter)?.label ??
    "Только согласованные"
  );
}

export function templateLabelFor(template: string): string {
  return REPORT_TEMPLATES.find((item) => item.value === template)?.label ?? template;
}

export function formatReportGeneratedAt(iso: string): string {
  return formatJournalDate(iso);
}

export function formatPendingDateRange(row: ReportRow): string {
  return `${formatDateRu(row.period.start_date)} — ${formatDateRu(row.period.end_date)}`;
}
