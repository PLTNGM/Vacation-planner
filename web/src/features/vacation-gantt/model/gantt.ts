import type {
  CalendarDayResponse,
  CollisionIntervalResponse,
  CollisionKind,
  CollisionSeverity,
  ControlGroupGanttResponse,
  GanttMemberResponse,
  GanttVacationBarResponse,
  GanttVacationStatus,
} from "@/shared/api/types";
import { addDays, daysInclusive, formatDateRu, toCalendarDate } from "@/shared/lib/date";

export type GanttScale = "year" | "quarter" | "month";
export type GanttStatusFilter = "all" | "approved" | "pending";

export const GANTT_SCALE_LABELS: Record<GanttScale, string> = {
  year: "Год",
  quarter: "Квартал",
  month: "Месяц",
};

export const GANTT_STATUS_LABELS: Record<GanttVacationStatus, string> = {
  approved: "Согласовано",
  pending: "На согласовании",
  revision: "На доработке",
  draft: "Черновик",
  rejected: "Отклонено",
  withdrawn: "Отозвано",
  cancelled: "Отменено",
};

export const MONTHS_SHORT = [
  "янв",
  "фев",
  "мар",
  "апр",
  "май",
  "июн",
  "июл",
  "авг",
  "сен",
  "окт",
  "ноя",
  "дек",
] as const;

export const MONTHS_NOMINATIVE = [
  "Январь",
  "Февраль",
  "Март",
  "Апрель",
  "Май",
  "Июнь",
  "Июль",
  "Август",
  "Сентябрь",
  "Октябрь",
  "Ноябрь",
  "Декабрь",
] as const;

export const WEEKDAYS_SHORT = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"] as const;

const QUARTER_LABELS = ["I квартал", "II квартал", "III квартал", "IV квартал"] as const;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function isoDate(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

export function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

export function weekdayIndex(date: string): number {
  const parsed = new Date(`${date}T00:00:00Z`);
  return (parsed.getUTCDay() + 6) % 7;
}

export type GanttVisibleRange = {
  start: string;
  end: string;
  totalDays: number;
  label: string;
  startMonth: number;
  endMonth: number;
  periodIndex: number;
  periodCount: number;
};

/** Видимый период шкалы для выбранного масштаба. */
export function getVisibleRange(
  year: number,
  scale: GanttScale,
  anchorMonth: number,
): GanttVisibleRange {
  const safeMonth = Math.min(11, Math.max(0, anchorMonth));

  if (scale === "year") {
    return {
      start: `${year}-01-01`,
      end: `${year}-12-31`,
      totalDays: daysInclusive(`${year}-01-01`, `${year}-12-31`),
      label: String(year),
      startMonth: 0,
      endMonth: 11,
      periodIndex: 0,
      periodCount: 1,
    };
  }

  if (scale === "quarter") {
    const quarter = Math.floor(safeMonth / 3);
    const startMonth = quarter * 3;
    const endMonth = startMonth + 2;
    const start = isoDate(year, startMonth, 1);
    const end = isoDate(year, endMonth, daysInMonth(year, endMonth));
    return {
      start,
      end,
      totalDays: daysInclusive(start, end),
      label: `${QUARTER_LABELS[quarter]} ${year}`,
      startMonth,
      endMonth,
      periodIndex: quarter,
      periodCount: 4,
    };
  }

  const start = isoDate(year, safeMonth, 1);
  const end = isoDate(year, safeMonth, daysInMonth(year, safeMonth));
  return {
    start,
    end,
    totalDays: daysInclusive(start, end),
    label: `${MONTHS_NOMINATIVE[safeMonth]} ${year}`,
    startMonth: safeMonth,
    endMonth: safeMonth,
    periodIndex: safeMonth,
    periodCount: 12,
  };
}

export type GanttTimelineSegment = {
  key: string;
  label: string;
  startDate: string;
  widthPercent: number;
  day: number | null;
  isWeekend: boolean;
  isHoliday: boolean;
  holidayTitle?: string;
};

/** Сегменты шапки шкалы: месяцы для года/квартала, дни для месяца. */
export function getTimelineSegments(
  range: GanttVisibleRange,
  scale: GanttScale,
  year: number,
  holidays: readonly CalendarDayResponse[],
): GanttTimelineSegment[] {
  if (scale === "month") {
    const month = range.startMonth;
    const days = daysInMonth(year, month);
    const holidayMap = new Map(
      holidays
        .filter((day) => day.day_type === "holiday")
        .map((day) => [day.day_date, day.holiday?.title ?? "Праздник"]),
    );
    return Array.from({ length: days }, (_, index) => {
      const day = index + 1;
      const date = isoDate(year, month, day);
      return {
        key: date,
        label: String(day),
        startDate: date,
        widthPercent: 100 / days,
        day,
        isWeekend: weekdayIndex(date) >= 5,
        isHoliday: holidayMap.has(date),
        holidayTitle: holidayMap.get(date),
      };
    });
  }

  const holidayMonths = new Set(
    holidays
      .filter((day) => day.day_type === "holiday")
      .map((day) => `${Number(day.day_date.slice(0, 4))}-${day.day_date.slice(5, 7)}`),
  );

  return Array.from(
    { length: range.endMonth - range.startMonth + 1 },
    (_, index) => {
      const month = range.startMonth + index;
      const days = daysInMonth(year, month);
      const key = `${year}-${pad2(month + 1)}`;
      return {
        key,
        label: MONTHS_SHORT[month] ?? String(month + 1),
        startDate: isoDate(year, month, 1),
        widthPercent: (days / range.totalDays) * 100,
        day: null,
        isWeekend: false,
        isHoliday: holidayMonths.has(key),
      };
    },
  );
}

export type GanttBarPosition = {
  leftPercent: number;
  widthPercent: number;
};

/** Позиция полосы в процентах от видимого диапазона с обрезкой по границам. */
export function getBarPosition(
  startDate: string,
  endDate: string,
  range: GanttVisibleRange,
): GanttBarPosition | null {
  const start = startDate < range.start ? range.start : startDate;
  const end = endDate > range.end ? range.end : endDate;
  if (end < range.start || start > range.end || end < start) return null;
  const offset = daysInclusive(range.start, start) - 1;
  const length = daysInclusive(start, end);
  return {
    leftPercent: (offset / range.totalDays) * 100,
    widthPercent: (length / range.totalDays) * 100,
  };
}

export type GanttHolidayMarker = {
  date: string;
  title: string;
  leftPercent: number;
};

export function getHolidayMarkers(
  holidays: readonly CalendarDayResponse[],
  range: GanttVisibleRange,
): GanttHolidayMarker[] {
  return holidays
    .filter(
      (day) =>
        day.day_type === "holiday" &&
        day.day_date >= range.start &&
        day.day_date <= range.end,
    )
    .map((day) => ({
      date: day.day_date,
      title: day.holiday?.title ?? "Праздник",
      leftPercent:
        ((daysInclusive(range.start, day.day_date) - 1) / range.totalDays) * 100,
    }));
}

export function dateFromTimelineRatio(range: GanttVisibleRange, ratio: number): string {
  const clamped = Math.min(0.9999, Math.max(0, ratio));
  const offset = Math.floor(clamped * range.totalDays);
  return addDays(range.start, offset);
}

/** Позиция линии «Сегодня» в процентах от видимой шкалы; null — сегодня вне периода. */
export function getTodayPosition(range: GanttVisibleRange): number | null {
  const today = toCalendarDate(new Date());
  if (today < range.start || today > range.end) return null;
  const offset = daysInclusive(range.start, today) - 1;
  return (offset / range.totalDays) * 100;
}

export function shiftAnchorMonth(
  scale: GanttScale,
  anchorMonth: number,
  direction: -1 | 1,
): number {
  if (scale === "year") return 0;
  if (scale === "quarter") {
    const quarter = Math.floor(anchorMonth / 3);
    const nextQuarter = Math.min(3, Math.max(0, quarter + direction));
    return nextQuarter * 3;
  }
  return Math.min(11, Math.max(0, anchorMonth + direction));
}

export function canShiftPeriod(
  scale: GanttScale,
  anchorMonth: number,
  direction: -1 | 1,
): boolean {
  if (scale === "year") return false;
  const next = shiftAnchorMonth(scale, anchorMonth, direction);
  return next !== (scale === "quarter" ? Math.floor(anchorMonth / 3) * 3 : anchorMonth);
}

export type AbsenceEmployee = {
  fullName: string;
  groupName: string;
  status: GanttVacationStatus;
  startDate: string;
  endDate: string;
};

export type AbsenceRoleGroup = {
  roleKey: string;
  roleName: string;
  color: string;
  employees: AbsenceEmployee[];
};

/** Кто отсутствует в выбранный день, с группировкой по ролям. */
export function buildAbsencesForDate(
  groups: readonly ControlGroupGanttResponse[],
  date: string,
): AbsenceRoleGroup[] {
  const byRole = new Map<string, AbsenceRoleGroup>();

  for (const group of groups) {
    for (const member of group.members) {
      const activeVacations = member.vacations.filter(
        (vacation) =>
          vacation.display_start_date <= date && vacation.display_end_date >= date,
      );
      if (activeVacations.length === 0) continue;
      const roles =
        member.roles.length > 0
          ? member.roles
          : [{ id: 0, name: "Без роли", color: member.primary_color }];

      for (const role of roles) {
        const key = `${role.id}-${role.name}`;
        const bucket = byRole.get(key) ?? {
          roleKey: key,
          roleName: role.name,
          color: role.color || member.primary_color,
          employees: [],
        };
        for (const vacation of activeVacations) {
          bucket.employees.push({
            fullName: member.full_name,
            groupName: group.control_group_name,
            status: vacation.status,
            startDate: vacation.start_date,
            endDate: vacation.end_date,
          });
        }
        byRole.set(key, bucket);
      }
    }
  }

  return Array.from(byRole.values()).sort((left, right) =>
    left.roleName.localeCompare(right.roleName, "ru"),
  );
}

export function getCollisionKindLabel(kind: CollisionKind): string {
  return kind === "collision" ? "Коллизия взаимозаменяемости" : "Отсутствие дублёра";
}

export function getCollisionSeverityLabel(severity: CollisionSeverity): string {
  if (severity === "confirmed") return "Подтверждена";
  if (severity === "potential") return "Потенциальная";
  return "Предупреждение";
}

export function getCollisionBarClass(severity: CollisionSeverity): string {
  if (severity === "confirmed") return "bg-[#D92D20] text-white";
  if (severity === "potential") return "bg-accent text-ink";
  return "bg-[#8A8478] text-white";
}

export function getVacationBarTitle(
  member: GanttMemberResponse,
  vacation: GanttVacationBarResponse,
  statusLabel?: string,
): string {
  return `${member.full_name}: ${formatDateRange(vacation.start_date, vacation.end_date)} · ${
    statusLabel ?? GANTT_STATUS_LABELS[vacation.status]
  } · ${vacation.calendar_days} календ. дн., ${vacation.vacation_days} отпускных, ${
    vacation.working_days
  } раб.`;
}

export function formatDateRange(start: string, end: string): string {
  if (start === end) return formatDateRu(start);
  return `${formatDateRu(start)} — ${formatDateRu(end)}`;
}

export function getCollisionDates(collision: CollisionIntervalResponse): string {
  return formatDateRange(collision.start_date, collision.end_date);
}
