import { useContext } from "react";
import { NavLink } from "react-router-dom";

import { useAuth } from "@/app/providers/useAuth";
import { YearContext } from "@/app/providers/year-context";
import { adminNavigation } from "@/shared/config/navigation";
import { hasRole } from "@/shared/config/permissions";
import { cn } from "@/shared/lib/cn";
import { StatusChip } from "@/shared/ui";

function CampaignCard({ year }: { year: number }) {
  return (
    <div className="mt-auto rounded-button border border-line bg-surface-soft p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[9.5px] font-bold tracking-[0.08em] text-faint uppercase">
            Текущая кампания
          </p>
          <p className="text-kpi font-bold text-ink">{year}</p>
        </div>
        <StatusChip tone="accent" size="compact">
          Активна
        </StatusChip>
      </div>

      <p className="mt-1 text-micro text-muted">Приём пожеланий до 31 октября</p>

      <div className="mt-2 h-1.5 overflow-hidden rounded-dot bg-line-muted">
        <div className="h-full rounded-dot bg-accent" style={{ width: "88.3%" }} />
      </div>

      <div className="mt-1 flex items-center justify-between gap-2 text-micro">
        <span className="font-medium text-ink-soft">189 из 214 заполнили</span>
        <span className="font-bold text-ink">88,3%</span>
      </div>

      <p className="mt-1 text-micro font-semibold text-ink">Дедлайн через 12 дней</p>
    </div>
  );
}

export function AdminSidebar() {
  const { user } = useAuth();
  const yearContext = useContext(YearContext);
  const year = yearContext?.selectedYear ?? new Date().getFullYear();
  const items = adminNavigation.filter((item) => hasRole(user?.systemRole, item.role));

  return (
    <aside className="hidden h-full w-[284px] shrink-0 flex-col overflow-y-auto rounded-card border border-line bg-surface p-3.5 pb-4 lg:flex">
      <p className="px-4 pt-2 text-overline font-bold tracking-[0.08em] text-faint uppercase">
        Разделы
      </p>

      <nav className="mt-1 flex flex-col gap-1" aria-label="Разделы">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cn(
                "flex h-10 items-center gap-2 rounded-control pl-3.5 text-body-strong transition-colors",
                isActive
                  ? "bg-ink font-semibold text-onDark [&_svg]:text-accent"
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

      <CampaignCard year={year} />
    </aside>
  );
}
