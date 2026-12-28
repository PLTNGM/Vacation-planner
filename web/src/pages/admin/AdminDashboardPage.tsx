import { AlertCircle, CheckCircle2, Clock, Layers, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useSelectedYear } from "@/app/providers/useSelectedYear";
import { useToast } from "@/app/providers/useToast";
import { useAllCampaignsQuery, useRemindCampaignMutation } from "@/entities/campaign";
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
import { ConfirmModal } from "@/shared/ui";

function formatCooldown(remainingMs: number): string {
  const totalMinutes = Math.max(1, Math.ceil(remainingMs / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return `${hours} ч ${minutes} мин`;
  if (hours > 0) return `${hours} ч`;
  return `${minutes} мин`;
}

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
  const remindMutation = useRemindCampaignMutation();
  const [remindOpen, setRemindOpen] = useState(false);
  const [reminderCooldown, setReminderCooldown] = useState<{
    campaignId: number;
    nextReminderAt: string;
  } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const vacationRequestsQuery = useAllVacationRequestsQuery({
    date_from: `${selectedYear}-01-01`,
    date_to: `${selectedYear}-12-31`,
  });

  const campaigns = useMemo(() => campaignsQuery.data?.items ?? [], [campaignsQuery.data?.items]);
  const selectedCampaign = useMemo(
    () => campaigns.find((item) => item.year === selectedYear) ?? null,
    [campaigns, selectedYear],
  );
  const selectedCampaignNextReminderAt =
    selectedCampaign && reminderCooldown?.campaignId === selectedCampaign.id
      ? reminderCooldown.nextReminderAt
      : (selectedCampaign?.next_reminder_at ?? null);
  const nextReminderMs = selectedCampaignNextReminderAt
    ? Date.parse(selectedCampaignNextReminderAt)
    : Number.NaN;
  const cooldownMs = Number.isFinite(nextReminderMs) ? nextReminderMs - nowMs : 0;
  const hasReminderCooldown = cooldownMs > 0;

  useEffect(() => {
    if (!hasReminderCooldown) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [hasReminderCooldown]);
  const employees = useMemo(() => employeesQuery.data?.items ?? [], [employeesQuery.data?.items]);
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
  const withoutPercentLabel = formatNumber(summary.withoutActiveRequestsPercent);
  const remindRecipients = summary.withoutActiveRequestsCount;
  const isSelectedCampaignActive = selectedCampaign?.status === "active";
  const canRemind =
    Boolean(selectedCampaign) &&
    isSelectedCampaignActive &&
    remindRecipients > 0 &&
    !hasReminderCooldown;
  const remindLabel =
    selectedCampaign && remindRecipients === 0 ? "Все сотрудники уже заполнили" : undefined;
  const remindHint = !selectedCampaign
    ? null
    : !isSelectedCampaignActive
      ? "Напоминания доступны только для активной кампании"
      : hasReminderCooldown
        ? `Повторить можно через ${formatCooldown(cooldownMs)}`
        : remindRecipients === 0
          ? "У всех сотрудников уже есть активные заявки"
          : null;

  const handleRemindConfirm = async () => {
    if (!selectedCampaign) return;
    try {
      const result = await remindMutation.mutateAsync(selectedCampaign.id);
      setReminderCooldown({
        campaignId: selectedCampaign.id,
        nextReminderAt: result.next_reminder_at,
      });
      setNowMs(Date.now());
      setRemindOpen(false);
      notify({
        title: "Напоминания отправлены",
        description:
          result.skipped_count > 0
            ? `Получателей: ${result.reminded_count}, пропущено: ${result.skipped_count}. Следующее напоминание станет доступно позже.`
            : `Получателей: ${result.reminded_count}. Следующее напоминание станет доступно позже.`,
        tone: "success",
      });
    } catch (caught) {
      setRemindOpen(false);
      if (isApiError(caught)) {
        if (caught.status === 404 || caught.status === 405 || caught.status === 501) {
          notify({
            title: "Рассылка напоминаний пока не подключена",
            description: "Backend-эндпоинт напоминаний ещё не реализован.",
            tone: "info",
          });
          return;
        }
        if (caught.status === 429) {
          notify({
            title: "Напоминание уже отправлялось",
            description: caught.message,
            tone: "info",
          });
          void campaignsQuery.refetch();
          return;
        }
        notify({
          title: "Не удалось отправить напоминания",
          description: caught.message,
          tone: "error",
        });
        return;
      }
      notify({
        title: "Не удалось отправить напоминания",
        description: "Проверьте соединение с сервером и попробуйте снова.",
        tone: "error",
      });
    }
  };

  return (
    <div className="flex flex-col min-[1440px]:min-h-0 min-[1440px]:flex-1 min-[1440px]:overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[26px] font-bold leading-[32px] text-ink sm:text-h1">
            Мониторинг кампании
          </h1>
          <p className="mt-2 text-body text-muted">
            {getHeaderSubtitle(selectedYear, selectedCampaign, campaignsQuery.isPending)}
          </p>
        </div>
      </header>

      <section
        aria-label="Сводные показатели"
        className="mt-4 hidden shrink-0 gap-[14px] min-[1440px]:grid min-[1440px]:grid-cols-5"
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

      <div className="mt-4 flex flex-col gap-4 min-[1440px]:min-h-0 min-[1440px]:flex-1 min-[1440px]:flex-row">
        <CampaignsSideCard
          selectedYear={selectedYear}
          campaigns={campaigns}
          summary={monitoring.summary}
          onCreate={() => navigate("/admin/campaigns/new")}
          onSelect={setSelectedYear}
          onRemind={() => {
            if (!canRemind) return;
            setRemindOpen(true);
          }}
          remindDisabled={!canRemind}
          remindBusy={remindMutation.isPending}
          remindLabel={remindLabel}
          remindHint={remindHint}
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

      <ConfirmModal
        open={remindOpen}
        title="Отправить напоминания?"
        description={`Напоминание получат ${remindRecipients} ${pluralize(remindRecipients, [
          "сотрудник",
          "сотрудника",
          "сотрудников",
        ])} без активной заявки на ${selectedYear} год. Повторно отправить можно будет через 24 часа.`}
        confirmLabel="Отправить напоминание"
        isLoading={remindMutation.isPending}
        onConfirm={() => void handleRemindConfirm()}
        onCancel={() => setRemindOpen(false)}
      />
    </div>
  );
}
