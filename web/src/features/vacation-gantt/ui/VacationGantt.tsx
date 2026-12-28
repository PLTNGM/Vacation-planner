import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  Undo2,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";

import { useCalendarQuery } from "@/entities/calendar";
import { useAllControlGroupsQuery } from "@/entities/control-group";
import { useControlGroupGanttQueries } from "@/entities/gantt";
import { RequestMessageFeed } from "@/features/manager-workflow";
import { isApiError } from "@/shared/api/errors";
import type {
  CollisionIntervalResponse,
  ControlGroupGanttResponse,
  GanttMemberResponse,
  GanttVacationBarResponse,
  GanttVacationStatus,
  VacationRequestStatus,
} from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import { formatDateRu, formatDateShort } from "@/shared/lib/date";
import {
  isInteger,
  isNullable,
  isNumberArray,
  isOneOf,
  isString,
  useSessionState,
} from "@/shared/lib/useSessionState";
import { Button, EmptyState, SearchInput, Skeleton } from "@/shared/ui";

import { GroupMultiSelect } from "./GroupMultiSelect";

import {
  buildAbsencesForDate,
  canShiftPeriod,
  dateFromTimelineRatio,
  formatDateRange,
  GANTT_SCALE_LABELS,
  GANTT_STATUS_LABELS,
  getBarPosition,
  getCollisionBarClass,
  getCollisionDates,
  getCollisionKindLabel,
  getCollisionSeverityLabel,
  getHolidayMarkers,
  getTimelineSegments,
  getTodayPosition,
  getVacationBarTitle,
  getVisibleRange,
  MONTHS_NOMINATIVE,
  shiftAnchorMonth,
  WEEKDAYS_SHORT,
  weekdayIndex,
  type GanttScale,
  type GanttStatusFilter,
} from "../model/gantt";

type GanttSelection =
  | {
      type: "vacation";
      group: ControlGroupGanttResponse;
      member: GanttMemberResponse;
      vacation: GanttVacationBarResponse;
    }
  | {
      type: "member";
      group: ControlGroupGanttResponse;
      member: GanttMemberResponse;
    }
  | {
      type: "collision";
      group: ControlGroupGanttResponse;
      collision: CollisionIntervalResponse;
    }
  | {
      type: "date";
      date: string;
    }
  | null;

type HoveredCollision = {
  collision: CollisionIntervalResponse;
  groupName: string;
  left: number;
  top: number;
  placement: "above" | "below";
} | null;

export type GanttVacationActionContext = {
  group: ControlGroupGanttResponse;
  member: GanttMemberResponse;
  vacation: GanttVacationBarResponse;
};

export type GanttCollisionActionContext = {
  group: ControlGroupGanttResponse;
  collision: CollisionIntervalResponse;
};

export type GanttRequestChangeContext =
  | ({ kind: "vacation" } & GanttVacationActionContext)
  | ({ kind: "collision" } & GanttCollisionActionContext);

type VacationGanttProps = {
  year: number;
  /** Точка входа R3: запрос изменения по периоду или коллизии. */
  onRequestChange?: (context: GanttRequestChangeContext) => void;
  /** Точка входа R3: сообщение сотруднику по выбранному периоду. */
  onMessageEmployee?: (context: GanttVacationActionContext) => void;
  /** Точка входа R5: возврат периода на доработку. */
  onReturnForRevision?: (context: GanttVacationActionContext) => void;
  /** Переход из пустого состояния «Нет данных за год». */
  onCheckFill?: () => void;
  /** C5: режим только просмотра без действий руководителя и переписки. */
  readOnly?: boolean;
  /** C5: скрыть коллизии и связанные с ними элементы. */
  hideCollisions?: boolean;
  /** C5: выделить строку текущего сотрудника. */
  highlightEmployeeId?: number | null;
  /** C5: ограничить список контрольных групп доступными сотруднику. */
  allowedGroupIds?: readonly number[];
  /** C5: дополнительные периоды сотрудника (все статусы) поверх данных Ганта. */
  extraVacationsByEmployee?: Readonly<Record<number, readonly GanttVacationBarResponse[]>>;
  title?: string;
  subtitle?: string;
};

type GanttFlatRow =
  | {
      key: string;
      type: "group";
      height: number;
      group: ControlGroupGanttResponse;
      collapsed: boolean;
    }
  | { key: string; type: "collisions"; height: number; group: ControlGroupGanttResponse }
  | {
      key: string;
      type: "member";
      height: number;
      group: ControlGroupGanttResponse;
      member: GanttMemberResponse;
    }
  | { key: string; type: "empty"; height: number; group: ControlGroupGanttResponse };

const LEFT_COLUMN_WIDTH = 280;
const GANTT_HEADER_HEIGHT = 40;
const DEFAULT_VIEWPORT_HEIGHT = 640;
const ROW_OVERSCAN = 6;
const GROUP_ROW_HEIGHT = 36;
const COLLISIONS_ROW_HEIGHT = 32;
const MEMBER_ROW_HEIGHT = 44;
const EMPTY_ROW_HEIGHT = 40;

function getStatusLabel(status: GanttVacationStatus): string {
  return GANTT_STATUS_LABELS[status];
}

function StatusBadge({ status }: { status: GanttVacationStatus }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded-[10px] px-2 text-[10px] leading-[12px] font-semibold whitespace-nowrap",
        status === "approved"
          ? "bg-ink text-onDark"
          : status === "pending"
            ? "bg-accent-soft text-ink"
            : status === "revision" || status === "draft"
              ? "bg-[#FFF3D6] text-[#8A6D00]"
              : "bg-surface-muted text-muted",
      )}
    >
      {getStatusLabel(status)}
    </span>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 text-[11.5px] leading-[15px]">
      <span className="text-muted">{label}</span>
      <span className="text-right font-semibold text-ink">{value}</span>
    </div>
  );
}

function TodayLine({
  leftPercent,
  withDot = false,
}: {
  leftPercent: number;
  withDot?: boolean;
}) {
  const [labelVisible, setLabelVisible] = useState(false);
  return (
    <span
      onMouseEnter={() => setLabelVisible(true)}
      onMouseLeave={() => setLabelVisible(false)}
      title="Сегодня"
      style={{ left: `${leftPercent}%` }}
      className="pointer-events-auto absolute inset-y-0 z-[6] w-3 -translate-x-1/2 cursor-default"
    >
      <span
        aria-hidden
        className="absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2 bg-accent"
      />
      {withDot && !labelVisible ? (
        <span
          aria-hidden
          style={{ left: "50%" }}
          className="absolute top-0 h-2.5 w-2.5 -translate-x-1/2 rounded-full border border-surface bg-accent shadow-sm"
        />
      ) : null}
      {labelVisible ? (
        <span
          role="tooltip"
          className="absolute top-1 left-1/2 z-40 -translate-x-1/2 rounded-[5px] bg-ink px-2 py-1 text-[10.5px] leading-[13px] font-semibold whitespace-nowrap text-onDark shadow-sm"
        >
          Сегодня
        </span>
      ) : null}
    </span>
  );
}

type HoverGuideStyle = { left: string; width: string } | null;

function resolveMonthGuide(
  segments: readonly { key: string; widthPercent: number }[],
  hoveredKey: string | null,
  scale: GanttScale,
): HoverGuideStyle {
  if (scale === "month" || !hoveredKey) return null;
  let offset = 0;
  for (const segment of segments) {
    if (segment.key === hoveredKey) {
      return { left: `${offset}%`, width: `${segment.widthPercent}%` };
    }
    offset += segment.widthPercent;
  }
  return null;
}

function resolveDayGuide(
  scale: GanttScale,
  offset: number | null,
  totalDays: number,
): HoverGuideStyle {
  if (scale !== "quarter" || offset === null || totalDays <= 0) return null;
  return {
    left: `${(offset / totalDays) * 100}%`,
    width: `${100 / totalDays}%`,
  };
}

function applyGuide(element: HTMLSpanElement | null, guide: HoverGuideStyle): void {
  if (!element) return;
  if (!guide) {
    element.style.display = "none";
    return;
  }
  element.style.display = "";
  element.style.left = guide.left;
  element.style.width = guide.width;
}

type HoverGuideRefs = {
  monthRef: RefObject<HTMLSpanElement | null>;
  dayRef: RefObject<HTMLSpanElement | null>;
};

/** Направляющие под курсором обновляются напрямую через DOM, без перерисовки строк. */
function HoverGuides({
  monthRef,
  dayRef,
  scope,
}: HoverGuideRefs & {
  scope: "header" | "body";
}) {
  return (
    <>
      <span
        ref={monthRef}
        aria-hidden
        data-gantt-hover-guide={`${scope}-month`}
        style={{ display: "none" }}
        className="pointer-events-none absolute inset-y-0 z-[4] border-x border-accent bg-accent/10"
      />
      <span
        ref={dayRef}
        aria-hidden
        data-gantt-hover-guide={`${scope}-day`}
        style={{ display: "none" }}
        className="pointer-events-none absolute inset-y-0 z-[5] border-x border-accent bg-accent/15"
      />
    </>
  );
}

function monthKeyAtRatio(
  segments: readonly { key: string; widthPercent: number }[],
  ratio: number,
): string | null {
  const target = Math.min(0.9999, Math.max(0, ratio)) * 100;
  let offset = 0;
  for (const segment of segments) {
    if (target >= offset && target < offset + segment.widthPercent) {
      return segment.key;
    }
    offset += segment.widthPercent;
  }
  return segments[segments.length - 1]?.key ?? null;
}

function ComplianceBlock({ member }: { member: GanttMemberResponse }) {
  if (!member.compliance) return null;
  const violations = member.compliance.checks.filter(
    (check) => check.status === "violation",
  );
  const checks = violations.length > 0 ? violations : member.compliance.checks;
  if (checks.length === 0) return null;
  return (
    <div className="mt-4">
      <p className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
        Проверки ТК РФ и ЛНД
      </p>
      <ul className="mt-2 space-y-2">
        {checks.map((check) => (
          <li
            key={check.code}
            className={cn(
              "rounded-[8px] border px-2.5 py-2 text-[10.5px] leading-[14px]",
              check.status === "violation"
                ? "border-danger-border bg-danger-soft text-danger"
                : "border-line-soft bg-surface-soft text-muted",
            )}
          >
            {check.message}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SelectionPanel({
  selection,
  groups,
  onClose,
  onRequestChange,
  onMessageEmployee,
  onReturnForRevision,
  readOnly = false,
}: {
  selection: Exclude<GanttSelection, null>;
  groups: readonly ControlGroupGanttResponse[];
  onClose: () => void;
  onRequestChange?: (context: GanttRequestChangeContext) => void;
  onMessageEmployee?: (context: GanttVacationActionContext) => void;
  onReturnForRevision?: (context: GanttVacationActionContext) => void;
  readOnly?: boolean;
}) {
  let eyebrow = "";
  let title = "";
  let body: ReactNode = null;

  if (selection.type === "vacation") {
    const { member, vacation } = selection;
    const effectiveStatus = vacation.status;
    eyebrow = "Период отпуска";
    title = member.full_name;
    body = (
      <>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <StatusBadge status={effectiveStatus} />
          <span className="text-[11px] leading-[14px] text-muted">
            {formatDateRange(vacation.start_date, vacation.end_date)}
          </span>
        </div>
        <div className="mt-4 space-y-2.5 rounded-[10px] border border-line-soft bg-surface-soft px-3.5 py-3">
          <DetailRow label="Календарных дней" value={String(vacation.calendar_days)} />
          <DetailRow label="Отпускных дней" value={String(vacation.vacation_days)} />
          <DetailRow label="Рабочих дней" value={String(vacation.working_days)} />
          <DetailRow
            label="Исключено праздников"
            value={String(vacation.excluded_holidays)}
          />
        </div>
        {vacation.unverified_years.length > 0 ? (
          <p className="mt-3 rounded-[8px] border border-accent-border bg-accent-soft px-2.5 py-2 text-[10.5px] leading-[14px] text-ink">
            Неподтверждённые годы календаря: {vacation.unverified_years.join(", ")}
          </p>
        ) : null}
        {!readOnly ? <ComplianceBlock member={member} /> : null}
        {!readOnly && !member.is_read_only ? (
          <>
            <div className="mt-4 flex flex-col gap-2">
              <Button
                disabled={!onRequestChange}
                onClick={() =>
                  onRequestChange?.({
                    kind: "vacation",
                    group: selection.group,
                    member,
                    vacation,
                  })
                }
              >
                <MessageSquare aria-hidden size={15} strokeWidth={1.6} />
                Запросить изменение
              </Button>
              <Button
                variant="secondary"
                disabled={!onMessageEmployee}
                onClick={() =>
                  onMessageEmployee?.({
                    group: selection.group,
                    member,
                    vacation,
                  })
                }
              >
                <MessageSquare aria-hidden size={15} strokeWidth={1.6} />
                Написать сотруднику
              </Button>
              <Button
                variant="secondary"
                disabled={!onReturnForRevision}
                onClick={() =>
                  onReturnForRevision?.({
                    group: selection.group,
                    member,
                    vacation,
                  })
                }
              >
                <Undo2 aria-hidden size={15} strokeWidth={1.6} />
                Вернуть на доработку
              </Button>
            </div>
            <RequestMessageFeed requestIds={[vacation.request_id]} />
          </>
        ) : null}
      </>
    );
  } else if (selection.type === "collision") {
    const { collision } = selection;
    const editableParticipants = collision.participants.filter(
      (participant) => !participant.is_read_only && participant.request_id != null,
    );
    const editableRequestIds = editableParticipants
      .map((participant) => participant.request_id)
      .filter((id): id is number => id != null);
    eyebrow = "Коллизия";
    title = getCollisionKindLabel(collision.kind);
    body = (
      <>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-ink">
            <span
              aria-hidden
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: collision.role_color }}
            />
            {collision.role_name}
          </span>
          <span
            className={cn(
              "inline-flex h-5 items-center rounded-[10px] px-2 text-[10px] font-semibold",
              getCollisionBarClass(collision.severity),
            )}
          >
            {getCollisionSeverityLabel(collision.severity)}
          </span>
        </div>
        <p className="mt-2 text-[11.5px] leading-[15px] text-muted">
          {collision.control_group_name} · {getCollisionDates(collision)}
        </p>
        <div className="mt-4 space-y-2.5 rounded-[10px] border border-line-soft bg-surface-soft px-3.5 py-3">
          <DetailRow label="Рабочих дней коллизии" value={String(collision.working_days_count)} />
          <DetailRow
            label="Носителей роли в группе"
            value={String(collision.active_role_members_count)}
          />
        </div>
        <p className="mt-4 text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
          Участники
        </p>
        <ul className="mt-2 space-y-1.5">
          {collision.participants.map((participant) => (
            <li
              key={`${participant.employee_id}-${participant.request_id ?? "ro"}-${participant.period_id ?? "none"}`}
              className="flex items-center justify-between gap-2 rounded-[8px] border border-line-soft px-2.5 py-2 text-[11.5px]"
            >
              <span className="min-w-0 truncate font-semibold text-ink">
                {participant.full_name}
              </span>
              <StatusBadge status={participant.request_status} />
            </li>
          ))}
        </ul>
        {!readOnly && editableParticipants.length > 0 ? (
          <div className="mt-4">
            <Button
              disabled={!onRequestChange}
              onClick={() =>
                onRequestChange?.({
                  kind: "collision",
                  group: selection.group,
                  collision,
                })
              }
            >
              <MessageSquare aria-hidden size={15} strokeWidth={1.6} />
              Запросить изменение
            </Button>
          </div>
        ) : null}
        {!readOnly && editableRequestIds.length > 0 ? (
          <RequestMessageFeed requestIds={editableRequestIds} />
        ) : null}
      </>
    );
  } else if (selection.type === "date") {
    const absences = buildAbsencesForDate(groups, selection.date);
    eyebrow = "Отсутствуют в этот день";
    title = formatDateRu(selection.date);
    body =
      absences.length === 0 ? (
        <p className="mt-4 rounded-[10px] border border-line-soft bg-surface-soft px-3.5 py-3 text-[12px] leading-[16px] text-muted">
          В этот день никто не отсутствует.
        </p>
      ) : (
        <div className="mt-4 space-y-4">
          {absences.map((roleGroup) => (
            <div key={roleGroup.roleKey}>
              <div className="flex items-center gap-2">
                <span
                  aria-hidden
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: roleGroup.color }}
                />
                <span className="text-[11.5px] font-semibold text-ink">
                  {roleGroup.roleName}
                </span>
                <span className="text-[10.5px] text-faint">
                  {roleGroup.employees.length}
                </span>
              </div>
              <ul className="mt-1.5 space-y-1.5">
                {roleGroup.employees.map((employee, index) => (
                  <li
                    key={`${employee.fullName}-${index}`}
                    className="rounded-[8px] border border-line-soft px-2.5 py-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-[11.5px] font-semibold text-ink">
                        {employee.fullName}
                      </span>
                      <StatusBadge status={employee.status} />
                    </div>
                    <p className="mt-0.5 text-[10px] leading-[13px] text-muted">
                      {employee.groupName} ·{" "}
                      {formatDateRange(employee.startDate, employee.endDate)}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      );
  } else {
    const { member } = selection;
    eyebrow = "Сотрудник";
    title = member.full_name;
    body = (
      <>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {member.roles.length > 0 ? (
            member.roles.map((role) => (
              <span
                key={role.id}
                className="inline-flex items-center gap-1.5 rounded-[10px] bg-surface-soft px-2.5 py-1 text-[10.5px] font-medium text-ink-soft"
              >
                <span
                  aria-hidden
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: role.color }}
                />
                {role.name}
              </span>
            ))
          ) : (
            <span className="text-[11px] text-muted">Роль не назначена</span>
          )}
          {!member.is_active ? (
            <span className="rounded-[10px] bg-surface-muted px-2.5 py-1 text-[10.5px] font-medium text-muted">
              Архивный
            </span>
          ) : null}
        </div>
        <div className="mt-4 space-y-2.5 rounded-[10px] border border-line-soft bg-surface-soft px-3.5 py-3">
          {member.compliance ? (
            <>
              <DetailRow
                label="Годовой отпуск"
                value={`${member.compliance.annual_vacation_days} дн.`}
              />
              <DetailRow
                label="Запланировано в году"
                value={`${member.compliance.planned_vacation_days_in_year} дн.`}
              />
            </>
          ) : null}
          <DetailRow label="Периодов в году" value={String(member.vacations.length)} />
        </div>
        <ComplianceBlock member={member} />
      </>
    );
  }

  return (
    <aside
      aria-label="Детали диаграммы"
      className="flex w-[320px] shrink-0 flex-col overflow-hidden border-l border-line bg-surface"
    >
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line-soft px-5 py-4">
        <div className="min-w-0">
          <p className="text-[9.5px] leading-[11px] font-bold tracking-[0.06em] text-faint uppercase">
            {eyebrow}
          </p>
          <h3 className="mt-1 text-[15px] leading-[19px] font-bold text-ink">{title}</h3>
        </div>
        <button
          type="button"
          aria-label="Закрыть панель"
          onClick={onClose}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-surface-muted text-muted transition-colors hover:text-ink"
        >
          <X aria-hidden size={14} strokeWidth={1.8} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{body}</div>
    </aside>
  );
}

/** Диаграмма Ганта по контрольным группам за выбранный год (C5 / R2, режим «Диаграмма»). */
export function VacationGantt({
  year,
  onRequestChange,
  onMessageEmployee,
  onReturnForRevision,
  onCheckFill,
  readOnly = false,
  hideCollisions = false,
  highlightEmployeeId = null,
  allowedGroupIds,
  extraVacationsByEmployee,
  title = "Диаграмма Ганта",
  subtitle,
}: VacationGanttProps) {
  const navigate = useNavigate();
  const groupsQuery = useAllControlGroupsQuery({ status: "active" });
  const calendarQuery = useCalendarQuery({ year });
  const scrollRef = useRef<HTMLDivElement>(null);

  const groups = useMemo(
    () =>
      (groupsQuery.data?.items ?? []).filter(
        (group) => !allowedGroupIds || allowedGroupIds.includes(group.id),
      ),
    [groupsQuery.data?.items, allowedGroupIds],
  );
  const holidays = useMemo(() => calendarQuery.data?.days ?? [], [calendarQuery.data?.days]);

  const [selectedGroupIds, setSelectedGroupIds] = useSessionState<number[] | null>(
    "vp:gantt:groups",
    null,
    isNullable(isNumberArray),
  );
  const [employeeQuery, setEmployeeQuery] = useSessionState("vp:gantt:employee", "", isString);
  const [statusFilter, setStatusFilter] = useSessionState<GanttStatusFilter>(
    "vp:gantt:status",
    "all",
    isOneOf<GanttStatusFilter>("all", "approved", "pending"),
  );
  const [scale, setScale] = useSessionState<GanttScale>(
    "vp:gantt:scale",
    "year",
    isOneOf<GanttScale>("year", "quarter", "month"),
  );
  const [anchorMonth, setAnchorMonth] = useSessionState(
    "vp:gantt:month",
    0,
    (value): value is number => isInteger(value) && value >= 0 && value <= 11,
  );
  const [selection, setSelection] = useState<GanttSelection>(null);
  const [hoveredCollision, setHoveredCollision] = useState<HoveredCollision>(null);
  const [collapsedGroupIds, setCollapsedGroupIds] = useSessionState<number[]>(
    "vp:gantt:collapsed",
    [],
    isNumberArray,
  );
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const headerMonthGuideRef = useRef<HTMLSpanElement>(null);
  const headerDayGuideRef = useRef<HTMLSpanElement>(null);
  const bodyMonthGuideRef = useRef<HTMLSpanElement>(null);
  const bodyDayGuideRef = useRef<HTMLSpanElement>(null);
  const lastHoverGuideRef = useRef<{ month: string | null; day: number | null }>({
    month: null,
    day: null,
  });
  const clearHoverGuides = useCallback(() => {
    lastHoverGuideRef.current = { month: null, day: null };
    applyGuide(headerMonthGuideRef.current, null);
    applyGuide(headerDayGuideRef.current, null);
    applyGuide(bodyMonthGuideRef.current, null);
    applyGuide(bodyDayGuideRef.current, null);
  }, []);

  const selectedGroupIdSet = useMemo(() => {
    const allIds = new Set(groups.map((group) => group.id));
    if (selectedGroupIds === null) return allIds;
    return new Set(selectedGroupIds.filter((id) => allIds.has(id)));
  }, [groups, selectedGroupIds]);
  const collapsedGroupIdSet = useMemo(
    () => new Set(collapsedGroupIds),
    [collapsedGroupIds],
  );
  const toggleGroupCollapsed = (groupId: number) => {
    clearHoverGuides();
    setCollapsedGroupIds((current) =>
      current.includes(groupId)
        ? current.filter((id) => id !== groupId)
        : [...current, groupId],
    );
  };
  const visibleGroupIds = useMemo(
    () => groups.filter((group) => selectedGroupIdSet.has(group.id)).map((group) => group.id),
    [groups, selectedGroupIdSet],
  );
  const statuses: VacationRequestStatus[] | undefined =
    statusFilter === "all" ? undefined : [statusFilter];

  const ganttQueries = useControlGroupGanttQueries(
    visibleGroupIds,
    { year, statuses },
    { enabled: visibleGroupIds.length > 0 },
  );

  const resetScroll = () => {
    setScrollTop(0);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };

  const handleToggleGroup = (groupId: number) => {
    resetScroll();
    setSelectedGroupIds((current) => {
      const allIds = groups.map((group) => group.id);
      const base =
        current === null ? allIds : current.filter((id) => allIds.includes(id));
      const next = base.includes(groupId)
        ? base.filter((id) => id !== groupId)
        : [...base, groupId];
      return next.length === allIds.length ? null : next;
    });
  };

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const update = () => setViewportHeight(element.clientHeight);
    update();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(update);
      observer.observe(element);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  const range = useMemo(
    () => getVisibleRange(year, scale, anchorMonth),
    [year, scale, anchorMonth],
  );
  const segments = useMemo(
    () => getTimelineSegments(range, scale, year, holidays),
    [range, scale, year, holidays],
  );
  const holidayMarkers = useMemo(
    () => getHolidayMarkers(holidays, range),
    [holidays, range],
  );
  const todayPercent = useMemo(() => getTodayPosition(range), [range]);

  const updateHoverGuides = useCallback(
    (monthKey: string | null, dayOffset: number | null) => {
      const last = lastHoverGuideRef.current;
      if (last.month === monthKey && last.day === dayOffset) return;
      lastHoverGuideRef.current = { month: monthKey, day: dayOffset };
      const monthGuide = resolveMonthGuide(segments, monthKey, scale);
      const dayGuide = resolveDayGuide(scale, dayOffset, range.totalDays);
      applyGuide(headerMonthGuideRef.current, monthGuide);
      applyGuide(bodyMonthGuideRef.current, monthGuide);
      applyGuide(headerDayGuideRef.current, dayGuide);
      applyGuide(bodyDayGuideRef.current, dayGuide);
    },
    [range.totalDays, scale, segments],
  );

  useEffect(() => {
    clearHoverGuides();
  }, [anchorMonth, clearHoverGuides, scale, year]);

  const ganttGroups = ganttQueries.data;
  const firstDataMonth = useMemo(() => {
    let earliest: string | null = null;
    for (const group of ganttGroups) {
      for (const member of group.members) {
        for (const vacation of member.vacations) {
          if (!earliest || vacation.display_start_date < earliest) {
            earliest = vacation.display_start_date;
          }
        }
      }
    }
    return earliest ? Number(earliest.slice(5, 7)) - 1 : null;
  }, [ganttGroups]);
  const isLoading = groupsQuery.isPending || ganttQueries.isPending;
  const isError = groupsQuery.isError || ganttQueries.isError;
  const errorObject = groupsQuery.error ?? ganttQueries.error;
  const errorMessage = isApiError(errorObject)
    ? errorObject.message
    : "Проверьте соединение с сервером и попробуйте снова";
  const normalizedEmployeeQuery = employeeQuery.trim().toLowerCase();
  const hasGanttData = ganttGroups.some(
    (group) =>
      (!hideCollisions && group.collisions.length > 0) ||
      group.members.some(
        (member) =>
          member.vacations.length > 0 ||
          (extraVacationsByEmployee?.[member.employee_id]?.length ?? 0) > 0,
      ),
  );

  const filteredGroups = useMemo(
    () =>
      ganttGroups
        .map((group) => {
          const members = group.members
            .map((member) => {
              const extra = extraVacationsByEmployee?.[member.employee_id] ?? [];
              if (extra.length === 0) return member;
              const existingIds = new Set(
                member.vacations.map((vacation) => vacation.request_id),
              );
              return {
                ...member,
                vacations: [
                  ...member.vacations,
                  ...extra.filter((vacation) => !existingIds.has(vacation.request_id)),
                ],
              };
            })
            .filter(
              (member) =>
                !normalizedEmployeeQuery ||
                member.full_name.toLowerCase().includes(normalizedEmployeeQuery),
            );
          const collisions = hideCollisions
            ? []
            : group.collisions.filter(
                (collision) =>
                  !normalizedEmployeeQuery ||
                  collision.participants.some((participant) =>
                    participant.full_name.toLowerCase().includes(normalizedEmployeeQuery),
                  ),
              );
          return {
            ...group,
            members,
            collisions,
          };
        })
        .filter((group) => !normalizedEmployeeQuery || group.members.length > 0),
    [
      ganttGroups,
      normalizedEmployeeQuery,
      extraVacationsByEmployee,
      hideCollisions,
    ],
  );

  const flatRows = useMemo<GanttFlatRow[]>(() => {
    const rows: GanttFlatRow[] = [];
    for (const group of filteredGroups) {
      const collapsed =
        collapsedGroupIdSet.has(group.control_group_id) && !normalizedEmployeeQuery;
      rows.push({
        key: `group-${group.control_group_id}`,
        type: "group",
        height: GROUP_ROW_HEIGHT,
        group,
        collapsed,
      });
      if (collapsed) continue;
      if (!hideCollisions && group.collisions.length > 0) {
        rows.push({
          key: `collisions-${group.control_group_id}`,
          type: "collisions",
          height: COLLISIONS_ROW_HEIGHT,
          group,
        });
      }
      if (group.members.length === 0) {
        rows.push({
          key: `empty-${group.control_group_id}`,
          type: "empty",
          height: EMPTY_ROW_HEIGHT,
          group,
        });
      } else {
        for (const member of group.members) {
          rows.push({
            key: `member-${group.control_group_id}-${member.employee_id}`,
            type: "member",
            height: MEMBER_ROW_HEIGHT,
            group,
            member,
          });
        }
      }
    }
    return rows;
  }, [
    collapsedGroupIdSet,
    filteredGroups,
    hideCollisions,
    normalizedEmployeeQuery,
  ]);

  const rowEntries = useMemo(() => {
    let top = 0;
    return flatRows.map((row) => {
      const entry = { row, top };
      top += row.height;
      return entry;
    });
  }, [flatRows]);

  const totalRowsHeight =
    rowEntries.length > 0
      ? rowEntries[rowEntries.length - 1].top + rowEntries[rowEntries.length - 1].row.height
      : 0;

  const visibleRowEntries = useMemo(() => {
    const effectiveHeight = viewportHeight > 0 ? viewportHeight : DEFAULT_VIEWPORT_HEIGHT;
    const maxTop = Math.max(0, totalRowsHeight - 1);
    const visibleTop = Math.min(Math.max(0, scrollTop), maxTop);
    const visibleBottom = Math.max(
      visibleTop,
      visibleTop + effectiveHeight - GANTT_HEADER_HEIGHT,
    );
    let start = rowEntries.findIndex((entry) => entry.top + entry.row.height > visibleTop);
    if (start === -1) start = rowEntries.length;
    start = Math.max(0, start - ROW_OVERSCAN);
    let end = start;
    while (end < rowEntries.length && rowEntries[end].top < visibleBottom) end += 1;
    end = Math.min(rowEntries.length, end + ROW_OVERSCAN);
    return rowEntries.slice(start, end);
  }, [rowEntries, scrollTop, totalRowsHeight, viewportHeight]);

  const topSpacerHeight = visibleRowEntries[0]?.top ?? 0;
  const lastVisibleEntry = visibleRowEntries[visibleRowEntries.length - 1];
  const bottomSpacerHeight = lastVisibleEntry
    ? Math.max(0, totalRowsHeight - (lastVisibleEntry.top + lastVisibleEntry.row.height))
    : totalRowsHeight;

  const retry = () => {
    if (groupsQuery.isError) void groupsQuery.refetch();
    if (ganttQueries.isError) void ganttQueries.refetch();
  };

  const handleTrackClick = (event: MouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button")) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = (event.clientX - rect.left) / rect.width;
    setSelection({ type: "date", date: dateFromTimelineRatio(range, ratio) });
  };

  const handleTrackHover = (event: MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(0.9999, Math.max(0, (event.clientX - rect.left) / rect.width));
    const nextDayOffset = scale === "quarter" ? Math.floor(ratio * range.totalDays) : null;
    const nextMonthKey = scale === "month" ? null : monthKeyAtRatio(segments, ratio);
    updateHoverGuides(nextMonthKey, nextDayOffset);
  };

  const handleTimelineLeave = () => {
    clearHoverGuides();
  };

  const showCollisionTooltip = (
    event: MouseEvent<HTMLButtonElement>,
    collision: CollisionIntervalResponse,
    groupName: string,
  ) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const placement: "above" | "below" = rect.top > 190 ? "above" : "below";
    const halfWidth = 160;
    const rawLeft = rect.left + rect.width / 2;
    const left = Math.min(
      Math.max(rawLeft, halfWidth + 12),
      Math.max(halfWidth + 12, window.innerWidth - halfWidth - 12),
    );
    setHoveredCollision({
      collision,
      groupName,
      left,
      top: placement === "above" ? rect.top : rect.bottom,
      placement,
    });
  };

  const timelineMinWidth = scale === "month" ? 720 : 640;

  return (
    <section
      aria-label="Диаграмма Ганта"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-card border border-line bg-surface"
    >
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-line-soft px-6 pt-4 pb-3">
        <div className="min-w-0">
          <h2 className="text-[18px] leading-[22px] font-bold text-ink">{title}</h2>
          <p className="mt-1 text-[11.5px] leading-[14px] text-muted">
            {subtitle ?? `Отпуска сотрудников по контрольным группам за ${year} год`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            className="h-9 w-[190px] text-[11.5px]"
            placeholder="Поиск сотрудника"
            aria-label="Поиск сотрудников"
            value={employeeQuery}
            onChange={(event) => {
              resetScroll();
              setEmployeeQuery(event.target.value);
            }}
          />

          <GroupMultiSelect
            groups={groups}
            selectedIds={selectedGroupIdSet}
            onToggle={handleToggleGroup}
            onSelectAll={() => {
              resetScroll();
              setSelectedGroupIds(null);
            }}
          />

          <div className="relative">
            <select
              aria-label="Статус заявок"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as GanttStatusFilter)}
              className="h-9 appearance-none rounded-control border border-line bg-surface pr-8 pl-3 text-[11.5px] font-medium text-ink-soft focus:border-accent focus:outline-none"
            >
              <option value="all">Все статусы</option>
              <option value="approved">Согласованные</option>
              <option value="pending">На согласовании</option>
            </select>
            <ChevronDown
              aria-hidden
              size={14}
              strokeWidth={1.8}
              className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted"
            />
          </div>

          <div
            role="group"
            aria-label="Масштаб шкалы"
            className="inline-flex h-9 items-center gap-0.5 rounded-control bg-page p-0.5"
          >
            {(["year", "quarter", "month"] as const).map((item) => {
              const active = item === scale;
              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setScale(item);
                    if (item === "year") {
                      setAnchorMonth(0);
                    } else if (scale === "year") {
                      const target = firstDataMonth ?? anchorMonth;
                      setAnchorMonth(
                        item === "quarter" ? Math.floor(target / 3) * 3 : target,
                      );
                    } else if (item === "quarter") {
                      setAnchorMonth(Math.floor(anchorMonth / 3) * 3);
                    }
                  }}
                  className={cn(
                    "h-8 rounded-[8px] px-3 text-[11.5px] leading-[14px] transition-colors",
                    active
                      ? "bg-ink font-semibold text-onDark"
                      : "font-medium text-ink-soft hover:bg-surface",
                  )}
                >
                  {GANTT_SCALE_LABELS[item]}
                </button>
              );
            })}
          </div>

          <div className="relative">
            <select
              aria-label="Месяц"
              value={anchorMonth}
              onChange={(event) => {
                const nextMonth = Number(event.target.value);
                setAnchorMonth(nextMonth);
                setScale("month");
              }}
              className="h-9 appearance-none rounded-control border border-line bg-surface pr-8 pl-3 text-[11.5px] font-medium text-ink-soft focus:border-accent focus:outline-none"
            >
              {Array.from({ length: 12 }, (_, month) => (
                <option key={month} value={month}>
                  {MONTHS_NOMINATIVE[month]}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden
              size={14}
              strokeWidth={1.8}
              className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted"
            />
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Предыдущий период"
              disabled={!canShiftPeriod(scale, anchorMonth, -1)}
              onClick={() => setAnchorMonth((current) => shiftAnchorMonth(scale, current, -1))}
              className="inline-flex h-9 w-9 items-center justify-center rounded-control border border-line bg-surface text-ink transition-colors hover:bg-surface-soft disabled:pointer-events-none disabled:opacity-40"
            >
              <ChevronLeft aria-hidden size={15} strokeWidth={1.8} />
            </button>
            <span className="min-w-[116px] text-center text-[11.5px] leading-[14px] font-semibold text-ink">
              {range.label}
            </span>
            <button
              type="button"
              aria-label="Следующий период"
              disabled={!canShiftPeriod(scale, anchorMonth, 1)}
              onClick={() => setAnchorMonth((current) => shiftAnchorMonth(scale, current, 1))}
              className="inline-flex h-9 w-9 items-center justify-center rounded-control border border-line bg-surface text-ink transition-colors hover:bg-surface-soft disabled:pointer-events-none disabled:opacity-40"
            >
              <ChevronRight aria-hidden size={15} strokeWidth={1.8} />
            </button>
          </div>
        </div>
      </header>

      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line-soft px-6 py-2 text-[10.5px] leading-[13px] text-muted">
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="flex items-center gap-0.5">
            <span className="h-2.5 w-2.5 rounded-[3px] bg-[#6B768F]" />
            <span className="h-2.5 w-2.5 rounded-[3px] bg-[#C9A227]" />
            <span className="h-2.5 w-2.5 rounded-[3px] bg-[#8A8478]" />
          </span>
          Цвет полосы — роль сотрудника
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="h-2.5 w-6 rounded-[3px] bg-[#6B768F]" />
          Согласовано
        </span>
        <span className="mr-6 flex items-center gap-1.5">
          <span
            aria-hidden
            className="h-2.5 w-6 rounded-[3px] border border-dashed border-ink/60 bg-[#6B768F]/40"
          />
          На согласовании
        </span>
        {!hideCollisions ? (
          <>
            <span className="flex items-center gap-1.5 font-semibold text-ink-soft">
              Коллизии:
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="h-2.5 w-2.5 rounded-[3px] bg-[#D92D20]" />
              подтверждённая
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="h-2.5 w-2.5 rounded-[3px] bg-accent" />
              потенциальная
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="h-2.5 w-2.5 rounded-[3px] bg-[#8A8478]" />
              нет дублёра
            </span>
          </>
        ) : null}
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-accent" />
          праздник
        </span>
      </div>

      <div className="flex min-h-0 flex-1">
        <div
          ref={scrollRef}
          data-testid="gantt-scroll"
          onScroll={(event) => {
            const next = event.currentTarget.scrollTop;
            setScrollTop((current) => (current === next ? current : next));
          }}
          className="min-h-0 min-w-0 flex-1 overflow-auto"
        >
          {isLoading ? (
            <div className="space-y-3 p-6" aria-label="Загрузка диаграммы Ганта">
              <Skeleton className="h-9 w-full" />
              {Array.from({ length: 6 }, (_, index) => (
                <div key={index} className="flex items-center gap-4">
                  <Skeleton className="h-8 w-[220px]" />
                  <Skeleton className="h-5 flex-1" />
                </div>
              ))}
            </div>
          ) : isError ? (
            <div className="p-6">
              <EmptyState
                title="Не удалось загрузить диаграмму Ганта"
                description={errorMessage}
                action={
                  <Button variant="secondary" onClick={retry}>
                    Повторить
                  </Button>
                }
              />
            </div>
          ) : groups.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="Нет активных контрольных групп"
                description={
                  readOnly
                    ? "Обратитесь к администратору, чтобы вас добавили в контрольную группу."
                    : "Нет назначенных контрольных групп. Обратитесь к администратору или создайте контрольную группу."
                }
              />
            </div>
          ) : visibleGroupIds.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="Контрольные группы не выбраны"
                description="Отметьте хотя бы одну группу в фильтре, чтобы увидеть график отпусков."
              />
            </div>
          ) : !hasGanttData ? (
            <div className="p-6">
              <EmptyState
                title="Нет данных за год"
                description={`За ${year} год нет сформированных периодов отпусков по выбранным группам.`}
                action={
                  <Button
                    variant="secondary"
                    onClick={() => {
                      if (onCheckFill) onCheckFill();
                      else navigate("/dashboard");
                    }}
                  >
                    Проверить заполнение
                  </Button>
                }
              />
            </div>
          ) : filteredGroups.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="Сотрудники не найдены"
                description="Попробуйте изменить поисковый запрос."
              />
            </div>
          ) : (
            <div
              className="relative"
              style={{ minWidth: LEFT_COLUMN_WIDTH + timelineMinWidth }}
            >
              <div className="sticky top-0 z-20 flex h-10 border-b border-line bg-surface">
                <div
                  className="sticky left-0 z-30 flex shrink-0 items-center border-r border-line bg-surface px-6 text-[9.5px] leading-[11px] font-bold tracking-[0.06em] text-faint uppercase"
                  style={{ width: LEFT_COLUMN_WIDTH }}
                >
                  Сотрудник
                </div>
                <div
                  className="relative flex min-w-0 flex-1"
                  onMouseMove={handleTrackHover}
                  onMouseLeave={handleTimelineLeave}
                >
                  {segments.map((segment) => (
                    <div
                      key={segment.key}
                      style={{ width: `${segment.widthPercent}%` }}
                      title={segment.holidayTitle}
                      className={cn(
                        "flex h-full flex-col items-center justify-center border-r border-line-soft text-[10px] leading-[12px] font-semibold last:border-r-0",
                        segment.isWeekend
                          ? "bg-[#EDE9DC]/60 text-muted"
                          : "text-ink-soft",
                        segment.isHoliday && "bg-accent-soft text-ink",
                      )}
                    >
                      <span>{segment.label}</span>
                      {scale === "month" ? (
                        <span className="text-[8px] leading-[9px] font-normal text-faint">
                          {WEEKDAYS_SHORT[weekdayIndex(segment.startDate)]}
                        </span>
                      ) : null}
                    </div>
                  ))}
                  {holidayMarkers.length > 0 ? (
                    <div
                      aria-hidden
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-1.5"
                    >
                      {holidayMarkers.map((marker) => (
                        <span
                          key={marker.date}
                          title={`${formatDateShort(marker.date)} · ${marker.title}`}
                          style={{ left: `${marker.leftPercent}%` }}
                          className="absolute h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-accent"
                        />
                      ))}
                    </div>
                  ) : null}
                  <HoverGuides
                    monthRef={headerMonthGuideRef}
                    dayRef={headerDayGuideRef}
                    scope="header"
                  />
                  {todayPercent !== null ? (
                    <TodayLine leftPercent={todayPercent} withDot />
                  ) : null}
                </div>
              </div>

              <div style={{ height: topSpacerHeight }} />

              {visibleRowEntries.map(({ row }) => {
                if (row.type === "group") {
                  const { group, collapsed } = row;
                  return (
                    <div
                      key={row.key}
                      className="flex h-9 border-b border-line bg-surface-soft"
                    >
                      <button
                        type="button"
                        aria-expanded={!collapsed}
                        aria-label={`${collapsed ? "Развернуть" : "Свернуть"} группу «${group.control_group_name}»`}
                        onClick={() => toggleGroupCollapsed(group.control_group_id)}
                        className="sticky left-0 z-10 flex shrink-0 items-center justify-between gap-2 border-r border-line bg-surface-soft px-6 text-left transition-colors hover:bg-surface-muted"
                        style={{ width: LEFT_COLUMN_WIDTH }}
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          {collapsed ? (
                            <ChevronRight
                              aria-hidden
                              size={14}
                              strokeWidth={1.8}
                              className="shrink-0 text-muted"
                            />
                          ) : (
                            <ChevronDown
                              aria-hidden
                              size={14}
                              strokeWidth={1.8}
                              className="shrink-0 text-muted"
                            />
                          )}
                          <span className="truncate text-[12px] leading-[15px] font-bold text-ink">
                            {group.control_group_name}
                          </span>
                        </span>
                        <span className="shrink-0 text-[10px] leading-[12px] text-muted">
                          {group.members.length} сотр.
                          {!group.is_active ? " · архив" : ""}
                        </span>
                      </button>
                      <div
                        className="relative min-w-0 flex-1"
                        onMouseMove={handleTrackHover}
                        onMouseLeave={handleTimelineLeave}
                      >
                        <div
                          aria-hidden
                          className="pointer-events-none absolute inset-0 flex"
                        >
                          {segments.map((segment) => (
                            <div
                              key={segment.key}
                              style={{ width: `${segment.widthPercent}%` }}
                              className="h-full border-r border-line-soft last:border-r-0"
                            />
                          ))}
                        </div>
                        {todayPercent !== null ? (
                          <TodayLine leftPercent={todayPercent} />
                        ) : null}
                      </div>
                    </div>
                  );
                }

                if (row.type === "collisions") {
                  const { group } = row;
                  return (
                    <div
                      key={row.key}
                      className="flex h-8 border-b border-line-soft bg-[#FFF9EC]"
                    >
                      <div
                        className="sticky left-0 z-10 flex shrink-0 items-center gap-2 border-r border-line bg-[#FFF9EC] px-6 text-[10.5px] leading-[13px] font-semibold text-[#8A6D00]"
                        style={{ width: LEFT_COLUMN_WIDTH }}
                      >
                        <AlertTriangle aria-hidden size={13} strokeWidth={1.8} />
                        Коллизии
                        <span className="rounded-[8px] bg-accent/40 px-1.5 text-[10px] font-bold text-ink">
                          {group.collisions.length}
                        </span>
                      </div>
                      <div
                        className="relative min-w-0 flex-1"
                        onMouseMove={handleTrackHover}
                        onMouseLeave={handleTimelineLeave}
                      >
                        {group.collisions.map((collision, index) => {
                          const position = getBarPosition(
                            collision.start_date,
                            collision.end_date,
                            range,
                          );
                          if (!position) return null;
                          return (
                            <button
                              key={`${collision.role_id}-${collision.start_date}-${index}`}
                              type="button"
                              onClick={() => {
                                setHoveredCollision(null);
                                setSelection({ type: "collision", group, collision });
                              }}
                              onMouseEnter={(event) =>
                                showCollisionTooltip(event, collision, group.control_group_name)
                              }
                              onMouseLeave={() => setHoveredCollision(null)}
                              onFocus={(event) =>
                                showCollisionTooltip(
                                  event as unknown as MouseEvent<HTMLButtonElement>,
                                  collision,
                                  group.control_group_name,
                                )
                              }
                              onBlur={() => setHoveredCollision(null)}
                              aria-label={`${getCollisionKindLabel(collision.kind)}: ${
                                collision.role_name
                              }, ${getCollisionDates(collision)}`}
                              style={{
                                left: `${position.leftPercent}%`,
                                width: `max(${position.widthPercent}%, 12px)`,
                              }}
                              className={cn(
                                "absolute top-1/2 z-10 h-[18px] -translate-y-1/2 cursor-pointer rounded-[5px] border border-white/70 shadow-sm transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                                getCollisionBarClass(collision.severity),
                              )}
                            />
                          );
                        })}
                        {todayPercent !== null ? (
                          <TodayLine leftPercent={todayPercent} />
                        ) : null}
                      </div>
                    </div>
                  );
                }

                if (row.type === "empty") {
                  return (
                    <div
                      key={row.key}
                      className="flex h-10 border-b border-line-soft"
                    >
                      <div
                        className="sticky left-0 z-10 shrink-0 border-r border-line bg-surface px-6 text-[11px] leading-[40px] text-muted"
                        style={{ width: LEFT_COLUMN_WIDTH }}
                      >
                        Нет сотрудников в группе
                      </div>
                      <div
                        className="relative min-w-0 flex-1"
                        onMouseMove={handleTrackHover}
                        onMouseLeave={handleTimelineLeave}
                      >
                        {todayPercent !== null ? (
                          <TodayLine leftPercent={todayPercent} />
                        ) : null}
                      </div>
                    </div>
                  );
                }

                const { group, member } = row;
                const selectedMember =
                  selection?.type === "member" &&
                  selection.member.employee_id === member.employee_id &&
                  selection.group.control_group_id === group.control_group_id;
                const isCurrentEmployee = highlightEmployeeId === member.employee_id;
                return (
                  <div
                    key={row.key}
                    data-testid="gantt-member-row"
                    className={cn(
                      "flex h-11 border-b border-line-soft bg-surface",
                      isCurrentEmployee && "bg-accent-soft/40",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setSelection({ type: "member", group, member })}
                      aria-pressed={selectedMember}
                      data-current-employee={isCurrentEmployee ? "true" : undefined}
                      className={cn(
                        "sticky left-0 z-10 flex shrink-0 items-center gap-2.5 border-r border-line px-6 text-left transition-colors hover:bg-surface-soft",
                        selectedMember && "bg-surface-soft",
                        isCurrentEmployee && "bg-accent-soft/60",
                      )}
                      style={{ width: LEFT_COLUMN_WIDTH }}
                    >
                      <span
                        aria-hidden
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: member.primary_color }}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] leading-[15px] font-semibold text-ink">
                          {member.full_name}
                          {isCurrentEmployee ? (
                            <span className="ml-1.5 rounded-[6px] bg-accent px-1 py-0.5 text-[9px] leading-[10px] font-bold text-ink">
                              Вы
                            </span>
                          ) : null}
                        </span>
                        <span className="block truncate text-[10px] leading-[12px] text-muted">
                          {member.roles.map((role) => role.name).join(", ") || "Без роли"}
                          {member.is_active ? "" : " · архив"}
                        </span>
                      </span>
                      {member.compliance?.has_violations ? (
                        <AlertTriangle
                          aria-label={`Есть нарушения: ${member.full_name}`}
                          size={14}
                          strokeWidth={1.8}
                          className="shrink-0 text-danger"
                        />
                      ) : null}
                    </button>

                    <div
                      className="relative min-w-0 flex-1 cursor-crosshair"
                      onClick={handleTrackClick}
                      onMouseMove={handleTrackHover}
                      onMouseLeave={handleTimelineLeave}
                    >
                      <div
                        aria-hidden
                        className="pointer-events-none absolute inset-0 flex"
                      >
                        {segments.map((segment) => (
                          <div
                            key={segment.key}
                            style={{ width: `${segment.widthPercent}%` }}
                            className={cn(
                              "h-full border-r border-line-soft last:border-r-0",
                              segment.isWeekend && "bg-[#EDE9DC]/60",
                              segment.isHoliday && "bg-accent-soft/50",
                            )}
                          />
                        ))}
                      </div>
                      {todayPercent !== null ? (
                        <TodayLine leftPercent={todayPercent} />
                      ) : null}

                      {member.vacations.map((vacation) => {
                        const position = getBarPosition(
                          vacation.display_start_date,
                          vacation.display_end_date,
                          range,
                        );
                        if (!position) return null;
                        const selected =
                          selection?.type === "vacation" &&
                          selection.vacation.request_id === vacation.request_id &&
                          selection.member.employee_id === member.employee_id &&
                          selection.group.control_group_id === group.control_group_id;
                        const effectiveStatus = vacation.status;
                        const effectiveStatusLabel = getStatusLabel(effectiveStatus);
                        return (
                          <button
                            key={vacation.period_id ?? vacation.request_id}
                            type="button"
                            title={getVacationBarTitle(
                              member,
                              vacation,
                              effectiveStatusLabel,
                            )}
                            aria-label={`${member.full_name}: ${formatDateRange(
                              vacation.start_date,
                              vacation.end_date,
                            )} — ${effectiveStatusLabel}`}
                            aria-pressed={selected}
                            onClick={(event) => {
                              event.stopPropagation();
                              setSelection({
                                type: "vacation",
                                group,
                                member,
                                vacation,
                              });
                            }}
                            style={{
                              left: `${position.leftPercent}%`,
                              width: `max(${position.widthPercent}%, 6px)`,
                              backgroundColor: member.primary_color,
                            }}
                            className={cn(
                              "absolute top-1/2 z-10 h-6 -translate-y-1/2 rounded-[6px] border border-white/50 shadow-sm transition hover:brightness-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                              (effectiveStatus === "pending" ||
                                effectiveStatus === "revision") &&
                                "opacity-65 [background-image:repeating-linear-gradient(135deg,transparent_0,transparent_4px,rgba(255,255,255,0.4)_4px,rgba(255,255,255,0.4)_8px)]",
                              selected && "ring-2 ring-ink ring-offset-1",
                            )}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              <div style={{ height: bottomSpacerHeight }} />

              <div
                aria-hidden
                className="pointer-events-none absolute right-0 bottom-0 z-[4]"
                style={{ top: GANTT_HEADER_HEIGHT, left: LEFT_COLUMN_WIDTH }}
              >
                <HoverGuides
                  monthRef={bodyMonthGuideRef}
                  dayRef={bodyDayGuideRef}
                  scope="body"
                />
              </div>
            </div>
          )}
        </div>

        {selection ? (
          <SelectionPanel
            selection={selection}
            groups={filteredGroups}
            onClose={() => setSelection(null)}
            onRequestChange={onRequestChange}
            onMessageEmployee={onMessageEmployee}
            onReturnForRevision={onReturnForRevision}
            readOnly={readOnly}
          />
        ) : null}
      </div>

      {hoveredCollision
        ? createPortal(
            <div
              role="tooltip"
              style={{
                left: hoveredCollision.left,
                top: hoveredCollision.top,
                transform:
                  hoveredCollision.placement === "above"
                    ? "translate(-50%, calc(-100% - 8px))"
                    : "translate(-50%, 8px)",
              }}
              className="pointer-events-none fixed z-[70] w-[300px] rounded-[10px] border border-line bg-surface px-3.5 py-3 shadow-[0_12px_30px_rgba(21,21,21,0.16)]"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11.5px] leading-[14px] font-bold text-ink">
                  {getCollisionKindLabel(hoveredCollision.collision.kind)}
                </p>
                <span
                  className={cn(
                    "inline-flex h-5 shrink-0 items-center rounded-[10px] px-2 text-[9.5px] leading-[12px] font-semibold",
                    getCollisionBarClass(hoveredCollision.collision.severity),
                  )}
                >
                  {getCollisionSeverityLabel(hoveredCollision.collision.severity)}
                </span>
              </div>
              <p className="mt-1.5 text-[10.5px] leading-[14px] text-ink-soft">
                {hoveredCollision.groupName} · роль «{hoveredCollision.collision.role_name}»
              </p>
              <p className="mt-1 text-[10.5px] leading-[14px] text-muted">
                {getCollisionDates(hoveredCollision.collision)} ·{" "}
                {hoveredCollision.collision.working_days_count} раб. дн.
              </p>
              <p className="mt-1 text-[10.5px] leading-[14px] text-muted">
                {hoveredCollision.collision.kind === "collision"
                  ? "На рабочие дни роли не остаётся доступных сотрудников."
                  : "На роли один сотрудник — подмены нет."}
              </p>
              {hoveredCollision.collision.participants.length > 0 ? (
                <p className="mt-1.5 border-t border-line-soft pt-1.5 text-[10.5px] leading-[14px] text-ink">
                  Отсутствуют:{" "}
                  {hoveredCollision.collision.participants
                    .map((participant) => participant.full_name)
                    .join(", ")}
                </p>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </section>
  );
}
