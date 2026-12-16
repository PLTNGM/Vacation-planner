import { NavLink } from "react-router-dom";

import { useAuth } from "@/app/providers/useAuth";
import { adminNavigation } from "@/shared/config/navigation";
import { hasRole } from "@/shared/config/permissions";
import { cn } from "@/shared/lib/cn";

export function AdminSidebar() {
  const { user } = useAuth();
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
    </aside>
  );
}
