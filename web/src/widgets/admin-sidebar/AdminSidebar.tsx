import { Link, NavLink } from "react-router-dom";

import { useAuth } from "@/app/providers/useAuth";
import { CAMPAIGN_STATUS_META, useCurrentCampaignQuery } from "@/entities/campaign";
import type { CampaignCurrentResponse } from "@/shared/api/types";
import { adminNavigation } from "@/shared/config/navigation";
import { hasExactRole, hasRole } from "@/shared/config/permissions";
import { cn } from "@/shared/lib/cn";
import { formatDateRu, parseCalendarDate } from "@/shared/lib/date";
import { daysWord, formatNumber } from "@/shared/lib/format";
import { buttonClassName, StatusChip } from "@/shared/ui";

function getLocalTodayIso(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getIntakeDeadlineLabel(intakeEndDate: string): string {
  const today = parseCalendarDate(getLocalTodayIso());
  const endDate = parseCalendarDate(intakeEndDate);
  const diffDays = Math.round((endDate.getTime() - today.getTime()) / 86_400_000);

  if (diffDays < 0) {
    return "Приём пожеланий завершён";
  }
  if (diffDays === 0) {
    return "Дедлайн сегодня";
  }
  return `Дедлайн через ${diffDays} ${daysWord(diffDays)}`;
}

function CampaignCard({
  campaign,
  canManageCampaigns,
}: {
  campaign: CampaignCurrentResponse | null;
  canManageCampaigns: boolean;
}) {
  if (!campaign) {
    return (
      <div className="mt-auto rounded-button border border-line bg-surface-soft p-3.5">
        <p className="text-[9.5px] font-bold tracking-[0.08em] text-faint uppercase">
          Текущая кампания
        </p>
        <p className="mt-1.5 text-cell font-semibold text-ink">Активная кампания не запущена</p>
        {canManageCampaigns ? (
          <Link
            to="/admin/campaigns"
            className={buttonClassName({
              variant: "secondary",
              fullWidth: true,
              className: "mt-2.5 h-8 text-micro",
            })}
          >
            Перейти к кампаниям
          </Link>
        ) : null}
      </div>
    );
  }

  const statusMeta = CAMPAIGN_STATUS_META[campaign.status];
  const progressWidth = Math.min(100, Math.max(0, campaign.progress_percent));

  return (
    <div className="mt-auto rounded-button border border-line bg-surface-soft p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[9.5px] font-bold tracking-[0.08em] text-faint uppercase">
            Текущая кампания
          </p>
          <p className="text-kpi font-bold text-ink">{campaign.year}</p>
        </div>
        <StatusChip tone={statusMeta.tone} size="compact">
          {statusMeta.label}
        </StatusChip>
      </div>

      <p className="mt-1 text-micro text-muted">
        Приём пожеланий до {formatDateRu(campaign.intake_end_date)}
      </p>

      <div className="mt-2 h-1.5 overflow-hidden rounded-dot bg-line-muted">
        <div className="h-full rounded-dot bg-accent" style={{ width: `${progressWidth}%` }} />
      </div>

      <div className="mt-1 flex items-center justify-between gap-2 text-micro">
        <span className="font-medium text-ink-soft">
          {campaign.filled_employees_count} из {campaign.active_employees_total} заполнили
        </span>
        <span className="font-bold text-ink">{formatNumber(campaign.progress_percent)}%</span>
      </div>

      <p className="mt-1 text-micro font-semibold text-ink">
        {getIntakeDeadlineLabel(campaign.intake_end_date)}
      </p>
    </div>
  );
}

export function AdminSidebar() {
  const { user } = useAuth();
  const { data } = useCurrentCampaignQuery({ enabled: Boolean(user) });
  const campaign = data?.campaign ?? null;
  const items = adminNavigation.filter((item) =>
    item.roles
      ? hasExactRole(user?.systemRole, item.roles)
      : hasRole(user?.systemRole, item.role),
  );

  return (
    <aside className="hidden h-full w-[284px] shrink-0 flex-col overflow-y-auto rounded-card border border-line bg-surface p-3.5 pb-4 lg:flex">
      <p className="px-4 pt-2 text-overline font-bold tracking-[0.08em] text-faint uppercase">
        Разделы
      </p>

      <nav className="mt-2.5 flex flex-col gap-1" aria-label="Разделы">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cn(
                "flex h-10 items-center gap-2 rounded-control pl-3.5 text-body-strong transition-colors",
                isActive
                  ? "bg-ink text-onDark [&_svg]:text-accent"
                  : "text-ink-soft hover:bg-surface-soft",
              )
            }
          >
            {({ isActive }) => (
              <>
                <item.icon
                  size={18}
                  strokeWidth={1.5}
                  aria-hidden
                  className={isActive ? "text-accent" : "text-muted"}
                />
                <span className="truncate">{item.label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <CampaignCard
        campaign={campaign}
        canManageCampaigns={user?.systemRole === "admin"}
      />
    </aside>
  );
}
