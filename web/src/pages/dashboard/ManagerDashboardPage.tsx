import { AlertCircle, CheckCircle2, Clock, Download, Layers, Users } from "lucide-react";
import { useMemo } from "react";
import { useNavigate } from "react-router-dom";

import { useSelectedYear } from "@/app/providers/useSelectedYear";
import { useAllCampaignsQuery } from "@/entities/campaign";
import { useAllControlGroupsQuery } from "@/entities/control-group";
import { useAllEmployeesQuery } from "@/entities/employee";
import { useAllVacationRequestsQuery } from "@/entities/vacation-request";
import {
  buildMonitoringData,
  ManagerSideCard,
  MonitorKpiTile,
  MonitoringCard,
} from "@/features/dashboard";
import { isApiError } from "@/shared/api/errors";
import type { CampaignResponse } from "@/shared/api/types";
import { formatDateShort } from "@/shared/lib/date";
import { formatNumber, pluralize } from "@/shared/lib/format";
import { Button, Card, EmptyState, Skeleton } from "@/shared/ui";

function getHeaderSubtitle(
  selectedYear: number,
  selectedCampaign: CampaignResponse | null,
  isCampaignsPending: boolean,
): string {
  if (selectedCampaign) {
    return `Кампания ${selectedCampaign.year} · приём пожеланий ${formatDateShort(selectedCampaign.intake_start_date)} – ${formatDateShort(selectedCampaign.intake_end_date)} · согласование ${formatDateShort(selectedCampaign.approval_start_date)} – ${formatDateShort(selectedCampaign.approval_end_date)}`;
  }
  if (isCampaignsPending) {
    return `Кампания ${selectedYear}`;
  }
  return `Кампания на ${selectedYear} год не создана · доступен просмотр прошлых периодов`;
}

/**
 * R1 · Дашборд руководителя (`/dashboard`).
 * Показывает состояние кампании, доступные контрольные группы, заполненность пожеланий,
 * заявки на проверке и сотрудников без заявок.
 */
export function ManagerDashboardPage() {
  const navigate = useNavigate();
  const { selectedYear } = useSelectedYear();

  const employeesQuery = useAllEmployeesQuery({ status: "active" });
  const controlGroupsQuery = useAllControlGroupsQuery({ status: "active" });
  const campaignsQuery = useAllCampaignsQuery();
  const vacationRequestsQuery = useAllVacationRequestsQuery({
    date_from: `${selectedYear}-01-01`,
    date_to: `${selectedYear}-12-31`,
  });

  const campaigns = useMemo(() => campaignsQuery.data?.items ?? [], [campaignsQuery.data?.items]);
  const selectedCampaign = useMemo(
    () => campaigns.find((item) => item.year === selectedYear) ?? null,
    [campaigns, selectedYear],
  );
  const hasActiveCampaign = selectedCampaign?.status === "active";
  const employees = useMemo(() => employeesQuery.data?.items ?? [], [employeesQuery.data?.items]);
  const groups = useMemo(
    () => controlGroupsQuery.data?.items ?? [],
    [controlGroupsQuery.data?.items],
  );
  const requests = useMemo(
    () => vacationRequestsQuery.data?.items ?? [],
    [vacationRequestsQuery.data?.items],
  );

  const activeEmployeesTotal = employeesQuery.data?.total ?? employees.length;
  const activeGroupsTotal = controlGroupsQuery.data?.total ?? groups.length;

  const monitoring = useMemo(
    () => buildMonitoringData(employees, activeEmployeesTotal, activeGroupsTotal, requests),
    [employees, activeEmployeesTotal, activeGroupsTotal, requests],
  );

  const isLoading =
    employeesQuery.isPending || controlGroupsQuery.isPending || vacationRequestsQuery.isPending;
  const isError =
    employeesQuery.isError || controlGroupsQuery.isError || vacationRequestsQuery.isError;
  const firstError =
    employeesQuery.error ?? controlGroupsQuery.error ?? vacationRequestsQuery.error;
  const errorMessage = isApiError(firstError) ? firstError.message : undefined;

  const retryAll = () => {
    void employeesQuery.refetch();
    void controlGroupsQuery.refetch();
    void campaignsQuery.refetch();
    void vacationRequestsQuery.refetch();
  };

  const { summary } = monitoring;
  const filledCount = summary.pendingEmployeesCount + summary.approvedEmployeesCount;
  const withoutPercentLabel = formatNumber(summary.withoutActiveRequestsPercent);
  const noGroups =
    !controlGroupsQuery.isPending && !controlGroupsQuery.isError && groups.length === 0;

  return (
    <div className="flex flex-col min-[1440px]:min-h-0 min-[1440px]:flex-1 min-[1440px]:overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[26px] font-bold leading-[32px] text-ink sm:text-h1">
            Дашборд руководителя
          </h1>
          <p className="mt-2 text-body text-muted">
            {getHeaderSubtitle(selectedYear, selectedCampaign, campaignsQuery.isPending)}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <Button
            variant="secondary"
            className="w-full sm:w-auto"
            onClick={() => navigate("/admin/reports")}
          >
            <Download aria-hidden size={16} strokeWidth={1.5} className="text-ink" />
            Выгрузить в Excel
          </Button>
        </div>
      </header>

      <section
        aria-label="Сводные показатели"
        className="mt-4 hidden shrink-0 gap-[14px] min-[1440px]:grid min-[1440px]:grid-cols-5"
      >
        <MonitorKpiTile
          label="Сотрудники"
          value={summary.activeEmployeesTotal}
          caption={`за ${selectedYear} год`}
          icon={<Users aria-hidden size={17} strokeWidth={1.5} />}
        />
        <MonitorKpiTile
          label="Контрольные группы"
          value={summary.activeGroupsTotal}
          caption={pluralize(summary.activeGroupsTotal, [
            "активная группа",
            "активные группы",
            "активных групп",
          ])}
          icon={<Layers aria-hidden size={17} strokeWidth={1.5} />}
        />
        <MonitorKpiTile
          label="Заполнили пожелания"
          value={filledCount}
          caption={`из ${summary.activeEmployeesTotal}`}
          icon={<CheckCircle2 aria-hidden size={17} strokeWidth={1.5} />}
        />
        <MonitorKpiTile
          label="На проверке"
          value={summary.pendingRequestsCount}
          caption={`${summary.pendingRequestsCount} ${pluralize(summary.pendingRequestsCount, [
            "заявка",
            "заявки",
            "заявок",
          ])}`}
          icon={<Clock aria-hidden size={17} strokeWidth={1.5} />}
        />
        <MonitorKpiTile
          tone="dark"
          label="Не отправили"
          value={summary.withoutActiveRequestsCount}
          caption={`${withoutPercentLabel} % от активных`}
          icon={<AlertCircle aria-hidden size={17} strokeWidth={1.5} />}
        />
      </section>

      <div className="mt-4 flex flex-col gap-4 min-[1440px]:min-h-0 min-[1440px]:flex-1 min-[1440px]:flex-row">
        <ManagerSideCard
          selectedYear={selectedYear}
          campaign={selectedCampaign}
          groups={groups}
          isGroupsLoading={controlGroupsQuery.isPending}
          isGroupsError={controlGroupsQuery.isError}
          hasActiveCampaign={hasActiveCampaign || campaignsQuery.isPending}
          onOpenGroup={(groupId) => navigate(`/admin/groups/${groupId}`)}
        />

        {isLoading && groups.length === 0 ? (
          <Card
            className="order-1 min-w-0 min-[1440px]:order-2 min-[1440px]:min-h-0 min-[1440px]:flex-1"
            bodyClassName="py-6"
          >
            <div className="flex flex-col gap-3" aria-label="Загрузка дашборда руководителя">
              {Array.from({ length: 6 }).map((_, index) => (
                <Skeleton key={index} className="h-10 w-full" />
              ))}
            </div>
          </Card>
        ) : noGroups ? (
          <Card className="order-1 min-w-0 min-[1440px]:order-2 min-[1440px]:min-h-0 min-[1440px]:flex-1">
            <EmptyState
              icon={<AlertCircle size={32} strokeWidth={1.5} />}
              title="Нет назначенных контрольных групп"
              description="Обратитесь к администратору, чтобы вам назначили контрольные группы."
            />
          </Card>
        ) : (
          <MonitoringCard
            selectedYear={selectedYear}
            rows={monitoring.rows}
            departments={monitoring.departments}
            summary={monitoring.summary}
            isLoading={isLoading}
            isError={isError}
            errorMessage={errorMessage}
            onRetry={retryAll}
            onExport={() => navigate("/admin/reports")}
          />
        )}
      </div>
    </div>
  );
}
