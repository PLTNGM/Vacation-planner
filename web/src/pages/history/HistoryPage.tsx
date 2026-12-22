import { Download } from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { useSelectedYear } from "@/app/providers/useSelectedYear";
import { useToast } from "@/app/providers/useToast";
import {
  CAMPAIGN_STATUS_META,
  useAllCampaignsQuery,
  useCampaignQuery,
} from "@/entities/campaign";
import { useAllControlGroupsQuery } from "@/entities/control-group";
import { useAllEmployeesQuery } from "@/entities/employee";
import { useAllVacationRequestsQuery } from "@/entities/vacation-request";
import {
  buildCampaignHistoryEvents,
  buildGroupHistoryEvents,
  buildHistoryProtocol,
  buildRequestHistoryEvents,
  DEFAULT_HISTORY_FILTERS,
  filterHistoryEvents,
  getHistoryAuthors,
  HISTORY_BACKEND_REQUIREMENTS,
  HISTORY_PROTOCOL_CONTRACT_NOTE,
  HISTORY_SCOPE_LABELS,
  HISTORY_TYPE_FILTER_OPTIONS,
  HistoryTimelineCard,
  serializeHistoryProtocol,
  type HistoryEventType,
  type HistoryFilters,
  type HistoryScope,
} from "@/features/audit-history";
import { useMockWorkflow } from "@/features/manager-workflow";
import { isApiError } from "@/shared/api/errors";
import { cn } from "@/shared/lib/cn";
import { formatDateRu } from "@/shared/lib/date";
import { Button, Card } from "@/shared/ui";

function parseId(raw: string | null): number | null {
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : null;
}

function inferInitialScope(searchParams: URLSearchParams): HistoryScope {
  const scopeParam = searchParams.get("scope");
  if (scopeParam === "request" || scopeParam === "group" || scopeParam === "campaign") {
    return scopeParam;
  }
  if (searchParams.get("group_id")) return "group";
  if (searchParams.get("campaign_id")) return "campaign";
  return "request";
}

function saveProtocolFile(content: string, fileName: string) {
  if (typeof URL.createObjectURL !== "function") return;
  const blob = new Blob([content], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/**
 * R7 · «История и аудит» (`/admin/history`).
 * Таймлайн событий заявки, контрольной группы или кампании с фильтрами
 * по типу, автору и дате и выгрузкой протокола.
 */
export function HistoryPage() {
  const [searchParams] = useSearchParams();
  const { selectedYear } = useSelectedYear();
  const { notify } = useToast();
  const workflow = useMockWorkflow();

  const [scope, setScope] = useState<HistoryScope>(() => inferInitialScope(searchParams));
  const [selectedRequestId, setSelectedRequestId] = useState<number | null>(() =>
    parseId(searchParams.get("request_id")),
  );
  const [selectedGroupId, setSelectedGroupId] = useState<number | null>(() =>
    parseId(searchParams.get("group_id")),
  );
  const [selectedCampaignId, setSelectedCampaignId] = useState<number | null>(() =>
    parseId(searchParams.get("campaign_id")),
  );
  const [filters, setFilters] = useState<HistoryFilters>(DEFAULT_HISTORY_FILTERS);

  const employeesQuery = useAllEmployeesQuery({ status: "all" });
  const groupsQuery = useAllControlGroupsQuery({ status: "all" });
  const requestsQuery = useAllVacationRequestsQuery({
    date_from: `${selectedYear}-01-01`,
    date_to: `${selectedYear}-12-31`,
  });
  const campaignsQuery = useAllCampaignsQuery();

  const employees = useMemo(
    () => employeesQuery.data?.items ?? [],
    [employeesQuery.data?.items],
  );
  const groups = useMemo(() => groupsQuery.data?.items ?? [], [groupsQuery.data?.items]);
  const requests = useMemo(
    () => requestsQuery.data?.items ?? [],
    [requestsQuery.data?.items],
  );
  const campaigns = useMemo(
    () => campaignsQuery.data?.items ?? [],
    [campaignsQuery.data?.items],
  );

  const selectedRequest =
    requests.find((request) => request.id === selectedRequestId) ?? requests[0] ?? null;
  const selectedGroup =
    groups.find((group) => group.id === selectedGroupId) ?? groups[0] ?? null;
  const selectedCampaign =
    campaigns.find((campaign) => campaign.id === selectedCampaignId) ?? campaigns[0] ?? null;

  const campaignQuery = useCampaignQuery(selectedCampaign?.id, {
    enabled: scope === "campaign" && selectedCampaign != null,
  });

  const employeeNameById = useMemo(() => {
    const map = new Map<number, string>();
    for (const employee of employees) {
      map.set(employee.id, employee.full_name);
    }
    return map;
  }, [employees]);

  const events = useMemo(() => {
    if (scope === "request") {
      return buildRequestHistoryEvents({
        requestId: selectedRequest?.id ?? null,
        request: selectedRequest,
        employeeName: selectedRequest
          ? (employeeNameById.get(selectedRequest.employee_id) ??
            selectedRequest.employee_full_name)
          : null,
        mockEvents: workflow.auditEvents,
      });
    }
    if (scope === "group") {
      return buildGroupHistoryEvents({
        group: selectedGroup,
        mockEvents: workflow.auditEvents,
      });
    }
    return buildCampaignHistoryEvents(campaignQuery.data ?? null);
  }, [
    scope,
    selectedRequest,
    selectedGroup,
    campaignQuery.data,
    employeeNameById,
    workflow.auditEvents,
  ]);

  const authors = useMemo(() => getHistoryAuthors(events), [events]);
  const effectiveAuthor =
    filters.author !== "all" && !authors.includes(filters.author) ? "all" : filters.author;
  const effectiveFilters: HistoryFilters = { ...filters, author: effectiveAuthor };
  const filteredEvents = useMemo(
    () =>
      filterHistoryEvents(events, {
        type: filters.type,
        author: effectiveAuthor,
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
      }),
    [events, filters.type, effectiveAuthor, filters.dateFrom, filters.dateTo],
  );

  const isLoading =
    scope === "request"
      ? employeesQuery.isPending || requestsQuery.isPending
      : scope === "group"
        ? groupsQuery.isPending
        : campaignsQuery.isPending ||
          (selectedCampaign != null && campaignQuery.isPending);

  const isError =
    scope === "request"
      ? employeesQuery.isError || requestsQuery.isError
      : scope === "group"
        ? groupsQuery.isError
        : campaignsQuery.isError ||
          (selectedCampaign != null && campaignQuery.isError);

  const firstError =
    scope === "request"
      ? (employeesQuery.error ?? requestsQuery.error)
      : scope === "group"
        ? groupsQuery.error
        : (campaignsQuery.error ?? (selectedCampaign != null ? campaignQuery.error : null));
  const errorMessage = isApiError(firstError)
    ? firstError.message
    : isError
      ? "Не удалось загрузить историю. Проверьте соединение и попробуйте снова."
      : undefined;

  const retry = () => {
    if (scope === "request") {
      void employeesQuery.refetch();
      void requestsQuery.refetch();
    } else if (scope === "group") {
      void groupsQuery.refetch();
    } else {
      void campaignsQuery.refetch();
      if (selectedCampaign != null) void campaignQuery.refetch();
    }
  };

  const resetFilters = () => setFilters(DEFAULT_HISTORY_FILTERS);

  const handleScopeChange = (next: HistoryScope) => {
    setScope(next);
    resetFilters();
  };

  const handleRequestChange = (requestId: number | null) => {
    setSelectedRequestId(requestId);
    resetFilters();
  };

  const handleGroupChange = (groupId: number | null) => {
    setSelectedGroupId(groupId);
    resetFilters();
  };

  const handleCampaignChange = (campaignId: number | null) => {
    setSelectedCampaignId(campaignId);
    resetFilters();
  };

  const entityId =
    scope === "request"
      ? (selectedRequest?.id ?? null)
      : scope === "group"
        ? (selectedGroup?.id ?? null)
        : (selectedCampaign?.id ?? null);

  const formatRequestSummary = (request: (typeof requests)[number]) =>
    request.periods
      .map((period) => `${formatDateRu(period.start_date)} — ${formatDateRu(period.end_date)}`)
      .join("; ");

  const entityTitle =
    scope === "request" && selectedRequest
      ? `${selectedRequest.employee_full_name} · ${formatRequestSummary(selectedRequest)}`
      : scope === "group" && selectedGroup
        ? selectedGroup.name
        : scope === "campaign" && selectedCampaign
          ? `Кампания ${selectedCampaign.year} · ${CAMPAIGN_STATUS_META[selectedCampaign.status].label}`
          : "Объект не выбран";

  const hasActiveFilters =
    filters.type !== "all" ||
    filters.author !== "all" ||
    filters.dateFrom !== "" ||
    filters.dateTo !== "";

  const handleExportProtocol = () => {
    const protocol = buildHistoryProtocol({
      scope,
      entity: { id: entityId, title: entityTitle },
      filters: effectiveFilters,
      events: filteredEvents,
    });
    const content = serializeHistoryProtocol(protocol);
    const fileName = `history-protocol-${scope}-${entityId ?? "all"}-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;
    saveProtocolFile(content, fileName);
    notify({
      title: "Протокол истории сформирован",
      description: `${fileName} · событий: ${filteredEvents.length}. Серверный контракт: GET /api/v1/audit/protocol.`,
      tone: "success",
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">История и аудит</h1>
          <p className="mt-2 text-body text-muted">
            Таймлайн событий заявок, контрольных групп и кампаний · {selectedYear} год
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={handleExportProtocol}
          disabled={filteredEvents.length === 0 || isLoading || isError}
          className="shrink-0"
        >
          <Download aria-hidden size={16} strokeWidth={1.6} />
          Выгрузить протокол
        </Button>
      </header>

      <Card
        title="Параметры истории"
        subtitle="Источники событий: API — реальные данные; Демо (mock-сессия) — действия текущей вкладки; Макет — требуется backend"
        className="mt-4 shrink-0"
        bodyClassName="flex flex-col gap-3 pt-3 pb-4"
      >
        <div role="tablist" aria-label="Объект истории" className="flex flex-wrap gap-2">
          {(["request", "group", "campaign"] as const).map((item) => {
            const active = scope === item;
            return (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleScopeChange(item)}
                className={cn(
                  "inline-flex h-8 items-center rounded-[8px] border px-3 text-[11.5px] leading-[14px] font-semibold transition-colors",
                  active
                    ? "border-ink bg-ink text-onDark"
                    : "border-line bg-surface text-ink-soft hover:bg-surface-soft",
                )}
              >
                {HISTORY_SCOPE_LABELS[item]}
              </button>
            );
          })}
        </div>

        <div className="grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.9fr)_minmax(0,0.7fr)_minmax(0,0.7fr)]">
          <label className="flex min-w-0 flex-col gap-1.5">
            <span className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
              {HISTORY_SCOPE_LABELS[scope]}
            </span>
            <select
              aria-label="Объект истории"
              value={entityId == null ? "" : String(entityId)}
              onChange={(event) => {
                const parsed = event.target.value ? Number(event.target.value) : null;
                if (scope === "request") handleRequestChange(parsed);
                else if (scope === "group") handleGroupChange(parsed);
                else handleCampaignChange(parsed);
              }}
              className="h-9 w-full rounded-control border border-line bg-surface px-3 text-[11.5px] text-ink focus:border-accent focus:outline-none"
            >
              {scope === "request" && requests.length === 0 ? (
                <option value="">Нет заявок за {selectedYear} год</option>
              ) : null}
              {scope === "group" && groups.length === 0 ? (
                <option value="">Нет контрольных групп</option>
              ) : null}
              {scope === "campaign" && campaigns.length === 0 ? (
                <option value="">Нет кампаний</option>
              ) : null}
              {scope === "request"
                ? requests.map((request) => (
                    <option key={request.id} value={request.id}>
                      {request.employee_full_name} · {formatRequestSummary(request)}
                    </option>
                  ))
                : null}
              {scope === "group"
                ? groups.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.name}
                    </option>
                  ))
                : null}
              {scope === "campaign"
                ? campaigns.map((campaign) => (
                    <option key={campaign.id} value={campaign.id}>
                      Кампания {campaign.year} · {CAMPAIGN_STATUS_META[campaign.status].label}
                    </option>
                  ))
                : null}
            </select>
          </label>

          <label className="flex min-w-0 flex-col gap-1.5">
            <span className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
              Тип события
            </span>
            <select
              aria-label="Тип события"
              value={filters.type}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  type: event.target.value as HistoryEventType | "all",
                }))
              }
              className="h-9 w-full rounded-control border border-line bg-surface px-3 text-[11.5px] text-ink focus:border-accent focus:outline-none"
            >
              <option value="all">Все типы</option>
              {HISTORY_TYPE_FILTER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex min-w-0 flex-col gap-1.5">
            <span className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
              Автор
            </span>
            <select
              aria-label="Автор"
              value={effectiveAuthor}
              onChange={(event) =>
                setFilters((current) => ({ ...current, author: event.target.value }))
              }
              className="h-9 w-full rounded-control border border-line bg-surface px-3 text-[11.5px] text-ink focus:border-accent focus:outline-none"
            >
              <option value="all">Все авторы</option>
              {authors.map((author) => (
                <option key={author} value={author}>
                  {author}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex min-w-0 flex-col gap-1.5">
              <span className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
                С даты
              </span>
              <input
                type="date"
                aria-label="С даты"
                value={filters.dateFrom}
                onChange={(event) =>
                  setFilters((current) => ({ ...current, dateFrom: event.target.value }))
                }
                className="h-9 w-full rounded-control border border-line bg-surface px-2.5 text-[11.5px] text-ink focus:border-accent focus:outline-none"
              />
            </label>
            <label className="flex min-w-0 flex-col gap-1.5">
              <span className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
                По дату
              </span>
              <input
                type="date"
                aria-label="По дату"
                value={filters.dateTo}
                onChange={(event) =>
                  setFilters((current) => ({ ...current, dateTo: event.target.value }))
                }
                className="h-9 w-full rounded-control border border-line bg-surface px-2.5 text-[11.5px] text-ink focus:border-accent focus:outline-none"
              />
            </label>
          </div>
        </div>

        <div
          role="note"
          aria-label="Требования к backend для истории"
          className="rounded-[10px] border border-line-soft bg-surface-soft px-3.5 py-2.5 text-[11px] leading-[15px] text-muted"
        >
          <p>{HISTORY_BACKEND_REQUIREMENTS[scope]}</p>
          <p className="mt-1 text-[10.5px] leading-[13px] text-faint">
            {HISTORY_PROTOCOL_CONTRACT_NOTE}
          </p>
        </div>
      </Card>

      <HistoryTimelineCard
        events={filteredEvents}
        totalEvents={events.length}
        isLoading={isLoading}
        isError={isError}
        errorMessage={errorMessage}
        onRetry={retry}
        hasActiveFilters={hasActiveFilters}
        className="mt-4 flex-1"
      />
    </div>
  );
}
