import { CalendarDays, ClipboardList, Wallet } from "lucide-react";
import { useMemo } from "react";
import { useNavigate } from "react-router-dom";

import { useAuth } from "@/app/providers/useAuth";
import { useSelectedYear } from "@/app/providers/useSelectedYear";
import {
  CAMPAIGN_STATUS_META,
  useAllCampaignsQuery,
  useCurrentCampaignQuery,
} from "@/entities/campaign";
import { useVacationBalanceQuery } from "@/entities/vacation-balance";
import { useAllVacationRequestsQuery } from "@/entities/vacation-request";
import {
  EMPLOYEE_STATUS_META,
  formatEmployeePeriodLabel,
  resolveEmployeeRequests,
  type EmployeeRequestView,
} from "@/features/employee-vacations";
import type { EmployeeVacationStatus } from "@/shared/api/types";
import { formatDateRu } from "@/shared/lib/date";
import { formatNumber, pluralize } from "@/shared/lib/format";
import {
  Button,
  Card,
  EmptyState,
  Skeleton,
  StatTile,
  StatusChip,
  type StatusTone,
} from "@/shared/ui";

function statusOfLatestRequest(requests: EmployeeRequestView[]): {
  label: string;
  tone: StatusTone;
} {
  const latest = requests[0];
  if (!latest) {
    return { label: "Не подана", tone: "outline" };
  }
  return EMPLOYEE_STATUS_META[latest.status as EmployeeVacationStatus];
}

/**
 * C1 · Главная страница сотрудника (`/dashboard`).
 * Карточка кампании, статус собственной заявки, остаток/норма дней и переход к заполнению пожеланий.
 */
export function EmployeeDashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { selectedYear } = useSelectedYear();

  const currentCampaignQuery = useCurrentCampaignQuery({ enabled: Boolean(user) });
  const campaignsQuery = useAllCampaignsQuery({}, { enabled: Boolean(user) });
  const employeeId = user?.employeeId ?? undefined;

  const campaigns = useMemo(() => campaignsQuery.data?.items ?? [], [campaignsQuery.data?.items]);
  const activeCampaign = useMemo(
    () =>
      currentCampaignQuery.data?.campaign ??
      campaigns.find((item) => item.status === "active") ??
      null,
    [campaigns, currentCampaignQuery.data?.campaign],
  );
  const latestCampaign = useMemo(
    () => activeCampaign ?? [...campaigns].sort((a, b) => b.year - a.year)[0] ?? null,
    [activeCampaign, campaigns],
  );
  const displayYear = latestCampaign?.year ?? selectedYear;

  const requestsQuery = useAllVacationRequestsQuery(
    {
      employee_id: employeeId,
      date_from: `${displayYear}-01-01`,
      date_to: `${displayYear}-12-31`,
    },
    { enabled: employeeId !== undefined },
  );
  const balanceQuery = useVacationBalanceQuery(employeeId, {
    enabled: employeeId !== undefined,
  });

  const requests = useMemo(() => {
    if (employeeId === undefined) return [];
    return resolveEmployeeRequests({
      apiRequests: requestsQuery.data?.items ?? [],
      employeeId,
      year: displayYear,
    });
  }, [employeeId, requestsQuery.data?.items, displayYear]);
  const requestStatus = statusOfLatestRequest(requests);
  const hasPendingRequest = requests.some(
    (request) =>
      request.status === "pending" || request.status === "draft" || request.status === "revision",
  );
  const balance = balanceQuery.data;
  const isLoading =
    currentCampaignQuery.isPending || campaignsQuery.isPending || requestsQuery.isPending;

  if (user && employeeId === undefined) {
    return (
      <div className="flex flex-col xl:min-h-0 xl:flex-1 xl:overflow-hidden">
        <header className="shrink-0">
          <h1 className="text-[26px] font-bold leading-[32px] text-ink sm:text-h1">Мои отпуска</h1>
          <p className="mt-2 text-body text-muted">Кампания планирования и статус вашей заявки</p>
        </header>
        <Card className="mt-4 min-w-0 xl:min-h-0 xl:flex-1">
          <EmptyState
            title="Учётная запись не привязана к сотруднику"
            description="Обратитесь к администратору, чтобы привязать учётную запись к карточке сотрудника."
          />
        </Card>
      </div>
    );
  }

  const campaignStatusLabel = latestCampaign
    ? CAMPAIGN_STATUS_META[latestCampaign.status].label
    : "Не создана";

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[26px] font-bold leading-[32px] text-ink sm:text-h1">Мои отпуска</h1>
          <p className="mt-2 text-body text-muted">Кампания планирования и статус вашей заявки</p>
        </div>
      </header>

      <section
        aria-label="Сводные показатели"
        className="mt-4 grid shrink-0 grid-cols-1 gap-[14px] md:grid-cols-3"
      >
        <StatTile
          className="h-auto min-h-[84px] xl:h-[84px]"
          label="Кампания"
          value={displayYear}
          hint={
            latestCampaign
              ? `${campaignStatusLabel} · приём пожеланий по ${formatDateRu(latestCampaign.intake_end_date)}`
              : "Кампания ещё не создана"
          }
        />
        <StatTile
          className="h-auto min-h-[84px] xl:h-[84px]"
          label="Статус заявки"
          value={requestStatus.label}
          hint={
            requests.length > 0
              ? `${requests.length} ${pluralize(requests.length, ["период", "периода", "периодов"])} в заявках за год`
              : "Заявок за выбранный год нет"
          }
        />
        <StatTile
          className="h-auto min-h-[84px] xl:h-[84px]"
          label="Остаток отпуска"
          value={balance ? `${formatNumber(balance.available_balance)} дн.` : "-"}
          hint={
            balance
              ? `Норма ${balance.annual_vacation_days} дн. · зарезервировано ${formatNumber(balance.reserved_days)} дн.`
              : balanceQuery.isError
                ? "Не удалось загрузить баланс"
                : "Загрузка баланса..."
          }
        />
      </section>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card
          title={latestCampaign ? `Кампания ${latestCampaign.year}` : "Кампания планирования"}
          subtitle={
            latestCampaign
              ? `Приём пожеланий: ${formatDateRu(latestCampaign.intake_start_date)} – ${formatDateRu(latestCampaign.intake_end_date)}`
              : "Активная кампания пока не запущена"
          }
          actions={
            latestCampaign ? (
              <StatusChip tone={CAMPAIGN_STATUS_META[latestCampaign.status].tone}>
                {campaignStatusLabel}
              </StatusChip>
            ) : null
          }
          bodyClassName="py-5"
        >
          {isLoading ? (
            <div className="flex flex-col gap-3" aria-label="Загрузка кампании">
              <Skeleton className="h-4 w-56" />
              <Skeleton className="h-4 w-72" />
              <Skeleton className="h-10 w-48" />
            </div>
          ) : activeCampaign ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <StatusChip tone={requestStatus.tone}>{requestStatus.label}</StatusChip>
                <span className="text-caption text-muted">
                  Согласование: {formatDateRu(activeCampaign.approval_start_date)} –{" "}
                  {formatDateRu(activeCampaign.approval_end_date)}
                </span>
              </div>
              <p className="text-caption text-muted">
                {balance
                  ? `Доступный остаток: ${formatNumber(balance.available_balance)} из ${balance.annual_vacation_days} дн.`
                  : "Баланс отпуска загружается..."}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={() => navigate("/my-vacations")}>
                  {hasPendingRequest ? "Продолжить заполнение" : "Заполнить пожелания"}
                </Button>
                <Button variant="secondary" onClick={() => navigate("/my-schedule")}>
                  Мой график
                </Button>
              </div>
            </div>
          ) : latestCampaign?.status === "draft" ? (
            <EmptyState
              icon={<CalendarDays size={32} strokeWidth={1.5} />}
              title="Кампания ещё не началась"
              description={`Приём пожеланий стартует ${formatDateRu(latestCampaign.intake_start_date)}.`}
            />
          ) : latestCampaign?.status === "done" ? (
            <EmptyState
              icon={<CalendarDays size={32} strokeWidth={1.5} />}
              title="Кампания завершена"
              description="Доступен просмотр утверждённого графика."
            />
          ) : (
            <EmptyState
              icon={<CalendarDays size={32} strokeWidth={1.5} />}
              title="Активная кампания не запущена"
              description="Когда администратор запустит кампанию, здесь появятся сроки и кнопка заполнения пожеланий."
            />
          )}
        </Card>

        <Card
          title="Мои заявки"
          subtitle={`Заявки на отпуск за ${displayYear} год`}
          actions={<ClipboardList aria-hidden size={20} strokeWidth={1.5} className="text-muted" />}
          bodyClassName="py-4"
        >
          {isLoading ? (
            <div className="flex flex-col gap-3" aria-label="Загрузка заявок">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : requestsQuery.isError ? (
            <EmptyState
              title="Не удалось загрузить заявки"
              description="Попробуйте обновить страницу позже."
            />
          ) : requests.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {requests.map((request) => {
                const meta = EMPLOYEE_STATUS_META[request.status];
                const vacationDays = request.periods.reduce(
                  (sum, period) => sum + (period.vacationDays ?? 0),
                  0,
                );
                return (
                  <li
                    key={request.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="text-cell font-semibold text-ink">
                        {request.periods.map(formatEmployeePeriodLabel).join("; ") ||
                          "Периоды не указаны"}
                      </p>
                      <p className="mt-0.5 text-micro text-muted">{vacationDays} дн. отпуска</p>
                    </div>
                    <StatusChip tone={meta.tone}>{meta.label}</StatusChip>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              icon={<Wallet size={32} strokeWidth={1.5} />}
              title="Заявок пока нет"
              description="После запуска кампании вы сможете выбрать желаемые периоды отпуска."
            />
          )}
        </Card>
      </div>
    </div>
  );
}
