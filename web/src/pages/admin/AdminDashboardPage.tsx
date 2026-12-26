import { AlertCircle, CheckCircle2, Clock, Download, Layers, Users } from "lucide-react";
import { useMemo } from "react";
import { useNavigate } from "react-router-dom";

import { useSelectedYear } from "@/app/providers/useSelectedYear";
import { useToast } from "@/app/providers/useToast";
import { useAllCampaignsQuery } from "@/entities/campaign";
import { useAllControlGroupsQuery } from "@/entities/control-group";
import { useDepartmentsQuery } from "@/entities/department";
import { useAllEmployeesQuery } from "@/entities/employee";
import { useAllVacationRequestsQuery } from "@/entities/vacation-request";
import {
  buildMonitoringData,
  CampaignsSideCard,
  MonitorKpiTile,
  MonitoringCard,
} from "@/features/dashboard";
import { isApiError } from "@/shared/api/errors";
import type { CampaignResponse } from "@/shared/api/types";
import { formatDateShort } from "@/shared/lib/date";
import { formatNumber, pluralize } from "@/shared/lib/format";
import { Button } from "@/shared/ui";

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
  return `Кампания на ${selectedYear} год не создана`;
}

/**
 * A9 · Обзор (`/admin`).
 * Пять KPI-плиток с реальными агрегатами по сотрудникам, контрольным группам и заявкам на отпуск,
 * карточка «Кампании» и таблица мониторинга планирования.
 * Диаграмма Ганта вынесена в отдельный раздел «Графики отпусков» (`/admin/graphics`).
 */
export function AdminDashboardPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const { selectedYear, setSelectedYear } = useSelectedYear();

  const employeesQuery = useAllEmployeesQuery({ status: "active" });
  const departmentsQuery = useDepartmentsQuery("all");
  const controlGroupsQuery = useAllControlGroupsQuery({ status: "active" });
  const campaignsQuery = useAllCampaignsQuery();
  const vacationRequestsQuery = useAllVacationRequestsQuery({
    date_from: `${selectedYear}-01-01`,
    date_to: `${selectedYear}-12-31`,
  });

  const campaigns = useMemo(
    () => campaignsQuery.data?.items ?? [],
    [campaignsQuery.data?.items],
  );
  const selectedCampaign = useMemo(
    () => campaigns.find((item) => item.year === selectedYear) ?? null,
    [campaigns, selectedYear],
  );
  const employees = useMemo(
    () => employeesQuery.data?.items ?? [],
    [employeesQuery.data?.items],
  );
  const requests = useMemo(
    () => vacationRequestsQuery.data?.items ?? [],
    [vacationRequestsQuery.data?.items],
  );
  const activeEmployeesTotal = employeesQuery.data?.total ?? employees.length;
  const activeGroupsTotal = controlGroupsQuery.data?.total ?? 0;

  const departments = useMemo(
    () =>
      (departmentsQuery.data ?? [])
        .map((department) => department.name)
        .sort((a, b) => a.localeCompare(b, "ru")),
    [departmentsQuery.data],
  );

  const monitoring = useMemo(
    () =>
      buildMonitoringData(employees, activeEmployeesTotal, activeGroupsTotal, requests),
    [employees, activeEmployeesTotal, activeGroupsTotal, requests],
  );

  const isLoading =
    employeesQuery.isPending || controlGroupsQuery.isPending || vacationRequestsQuery.isPending;
  const isError =
    employeesQuery.isError || controlGroupsQuery.isError || vacationRequestsQuery.isError;

  const firstError = employeesQuery.error ?? controlGroupsQuery.error ?? vacationRequestsQuery.error;
  const errorMessage = isApiError(firstError) ? firstError.message : undefined;

  const retryAll = () => {
    void employeesQuery.refetch();
    void controlGroupsQuery.refetch();
    void campaignsQuery.refetch();
    void vacationRequestsQuery.refetch();
  };

  const { summary } = monitoring;
  const withoutPercentLabel = formatNumber(summary.withoutActiveRequestsPercent);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">Мониторинг кампании</h1>
          <p className="mt-2 text-body text-muted">
            {getHeaderSubtitle(selectedYear, selectedCampaign, campaignsQuery.isPending)}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <Button variant="secondary" onClick={() => navigate("/admin/reports")}>
            <Download aria-hidden size={16} strokeWidth={1.5} className="text-ink" />
            Выгрузить в Excel
          </Button>
        </div>
      </header>

      <section
        aria-label="Сводные показатели"
        className="mt-4 grid shrink-0 grid-cols-2 gap-[14px] lg:grid-cols-3 xl:grid-cols-5"
      >
        <MonitorKpiTile
          label="Активные сотрудники"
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
          label="На согласовании"
          value={summary.pendingEmployeesCount}
          caption={`${summary.pendingRequestsCount} ${pluralize(summary.pendingRequestsCount, [
            "заявка",
            "заявки",
            "заявок",
          ])}`}
          icon={<Clock aria-hidden size={17} strokeWidth={1.5} />}
        />
        <MonitorKpiTile
          label="Согласовано"
          value={summary.approvedEmployeesCount}
          caption={`${summary.approvedRequestsCount} ${pluralize(summary.approvedRequestsCount, [
            "заявка",
            "заявки",
            "заявок",
          ])}`}
          icon={<CheckCircle2 aria-hidden size={17} strokeWidth={1.5} />}
        />
        <MonitorKpiTile
          tone="dark"
          label="Без заявок"
          value={summary.withoutActiveRequestsCount}
          caption={`${withoutPercentLabel} % от активных`}
          icon={<AlertCircle aria-hidden size={17} strokeWidth={1.5} />}
        />
      </section>

      <div className="mt-4 flex min-h-0 flex-1 gap-4">
        <CampaignsSideCard
          selectedYear={selectedYear}
          campaigns={campaigns}
          summary={monitoring.summary}
          onCreate={() => navigate("/admin/campaigns/new")}
          onSelect={setSelectedYear}
          onRemind={() =>
            notify({
              title: "Рассылка напоминаний пока не подключена",
              description: `Без активных заявок за ${selectedYear} год: ${summary.withoutActiveRequestsCount}`,
              tone: "info",
            })
          }
        />

        <MonitoringCard
          selectedYear={selectedYear}
          rows={monitoring.rows}
          departments={departments}
          summary={monitoring.summary}
          isLoading={isLoading}
          isError={isError}
          errorMessage={errorMessage}
          onRetry={retryAll}
          onExport={() => navigate("/admin/reports")}
        />
      </div>
    </div>
  );
}
