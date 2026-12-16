import { AlertCircle, CheckCircle2, Clock, Download, FilePen, Users } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { useToast } from "@/app/providers/useToast";
import { CampaignsSideCard, MonitoringCard, MonitorKpiTile } from "@/features/dashboard";
import { mockMonitoringSummary } from "@/mocks/dashboard-monitoring";
import { Button } from "@/shared/ui";

/**
 * A9 · Мониторинг кампании (`/admin`, фрейм 7583).
 * Пять KPI-плиток с иконками, слева карточка «Кампании» с текущим сбором пожеланий,
 * справа «Мониторинг заполнения» с поиском, фильтром подразделений, чипами и таблицей.
 */
export function AdminDashboardPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const summary = mockMonitoringSummary;
  const percentLabel = summary.percent.toLocaleString("ru-RU");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">Мониторинг кампании</h1>
          <p className="mt-2 text-body text-muted">
            Кампания {summary.year} · приём пожеланий до {summary.intakeUntil} · согласование до{" "}
            {summary.approvalUntil}
          </p>
        </div>

        <Button variant="secondary" onClick={() => navigate("/admin/reports")}>
          <Download aria-hidden size={16} strokeWidth={1.5} className="text-ink" />
          Выгрузить в Excel
        </Button>
      </header>

      <div className="mt-4 grid shrink-0 grid-cols-2 gap-[14px] lg:grid-cols-3 xl:grid-cols-5">
        <MonitorKpiTile
          label="Сотрудников в кампании"
          value={summary.total}
          caption={`${summary.groups} контрольные группы`}
          icon={<Users aria-hidden size={17} strokeWidth={1.5} />}
        />
        <MonitorKpiTile
          label="Заполнили пожелания"
          value={summary.filled}
          caption={`${percentLabel} % от штата`}
          icon={<FilePen aria-hidden size={17} strokeWidth={1.5} />}
        />
        <MonitorKpiTile
          label="На проверке"
          value={summary.review}
          caption="проверка с 1 ноября"
          icon={<Clock aria-hidden size={17} strokeWidth={1.5} />}
        />
        <MonitorKpiTile
          label="Согласовано"
          value={summary.approved}
          caption="согласование с 1 ноября"
          icon={<CheckCircle2 aria-hidden size={17} strokeWidth={1.5} />}
        />
        <MonitorKpiTile
          tone="dark"
          label="Не заполнили"
          value={summary.missing}
          caption={`дедлайн через ${summary.deadlineInDays} дней`}
          icon={<AlertCircle aria-hidden size={17} strokeWidth={1.5} />}
        />
      </div>

      <div className="mt-4 flex min-h-0 flex-1 gap-4">
        <CampaignsSideCard
          onCreate={() => navigate("/admin/campaigns/new")}
          onSelect={(year) => {
            if (year === summary.year) {
              navigate("/admin/campaigns/preview");
            } else {
              navigate("/admin/campaigns");
            }
          }}
          onRemind={() =>
            notify({
              title: "Напоминания отправлены",
              description: `${summary.missing} сотрудникам без заполненных пожеланий`,
              tone: "success",
            })
          }
        />

        <MonitoringCard
          onExport={() =>
            notify({
              title: "Файл Excel сформирован",
              description: `Мониторинг кампании ${summary.year} · ${summary.total} сотрудников`,
              tone: "success",
            })
          }
        />
      </div>
    </div>
  );
}
