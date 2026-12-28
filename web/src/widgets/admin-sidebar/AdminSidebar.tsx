import { LogOut } from "lucide-react";
import { useState } from "react";
import { Link, NavLink } from "react-router-dom";

import { useAuth } from "@/app/providers/useAuth";
import { CAMPAIGN_STATUS_META, useCurrentCampaignQuery } from "@/entities/campaign";
import type { CampaignCurrentResponse } from "@/shared/api/types";
import { adminNavigation } from "@/shared/config/navigation";
import { hasExactRole, hasRole, roleLabels } from "@/shared/config/permissions";
import { cn } from "@/shared/lib/cn";
import { formatDateRu, parseCalendarDate } from "@/shared/lib/date";
import { daysWord, formatNumber } from "@/shared/lib/format";
import { buttonClassName, LogoutConfirmModal, StatusChip } from "@/shared/ui";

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

function initialsOfName(name: string): string {
  return name
    .split(" ")
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

function CampaignCard({
  campaign,
  canManageCampaigns,
  onNavigate,
}: {
  campaign: CampaignCurrentResponse | null;
  canManageCampaigns: boolean;
  onNavigate?: () => void;
}) {
  if (!campaign) {
    return (
      <div className="mt-auto rounded-button border border-line bg-surface-soft p-3.5">
        <p className="text-[9.5px] font-bold uppercase tracking-[0.08em] text-faint">
          Текущая кампания
        </p>
        <p className="mt-1.5 text-cell font-semibold text-ink">Активная кампания не запущена</p>
        {canManageCampaigns ? (
          <Link
            to="/admin/campaigns"
            onClick={onNavigate}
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
          <p className="text-[9.5px] font-bold uppercase tracking-[0.08em] text-faint">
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

export type AdminSidebarContentProps = {
  onNavigate?: () => void;
  showUserFooter?: boolean;
  className?: string;
};

export function AdminSidebarContent({
  onNavigate,
  showUserFooter = false,
  className,
}: AdminSidebarContentProps) {
  const { user, signOut } = useAuth();
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const { data } = useCurrentCampaignQuery({ enabled: Boolean(user) });
  const campaign = data?.campaign ?? null;
  const items = adminNavigation.filter((item) =>
    item.roles ? hasExactRole(user?.systemRole, item.roles) : hasRole(user?.systemRole, item.role),
  );

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col overflow-y-auto p-3.5 pb-4", className)}>
      <p className="px-4 pt-2 text-overline font-bold uppercase tracking-[0.08em] text-faint">
        Разделы
      </p>

      <nav className="mt-2.5 flex flex-col gap-1" aria-label="Разделы">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={onNavigate}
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
        onNavigate={onNavigate}
      />

      {showUserFooter && user ? (
        <div className="mt-3 shrink-0 rounded-button border border-line bg-surface-soft p-3">
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-pill bg-ink text-[12px] font-bold text-onDark"
              aria-hidden
            >
              {initialsOfName(user.name)}
            </span>
            <div className="min-w-0">
              <p className="truncate text-cell font-bold text-ink">{user.name}</p>
              <p className="truncate text-micro text-muted">{roleLabels[user.systemRole]}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLogoutConfirmOpen(true)}
            className={buttonClassName({
              variant: "secondary",
              fullWidth: true,
              className: "mt-3 h-9 text-button",
            })}
          >
            <LogOut aria-hidden size={16} strokeWidth={1.5} />
            Выйти
          </button>
        </div>
      ) : null}

      <LogoutConfirmModal
        open={logoutConfirmOpen}
        onCancel={() => setLogoutConfirmOpen(false)}
        onConfirm={() => {
          setLogoutConfirmOpen(false);
          onNavigate?.();
          void signOut();
        }}
      />
    </div>
  );
}

export function AdminSidebar() {
  return (
    <aside className="hidden h-full w-[284px] shrink-0 rounded-card border border-line bg-surface lg:flex">
      <AdminSidebarContent />
    </aside>
  );
}
