import { Bell, CalendarDays, ChevronDown, LogOut } from "lucide-react";

import { useAuth } from "@/app/providers/useAuth";
import { mockCampaign } from "@/mocks/dashboard";
import { roleLabels } from "@/shared/config/permissions";
import { Logo } from "@/shared/ui";

function initials(name: string): string {
  return name
    .split(" ")
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

export function AppHeader() {
  const { user, signOut } = useAuth();
  const userName = user?.name ?? "Гость";

  return (
    <header className="relative bg-ink">
      <div className="mx-auto flex h-24 w-full max-w-[1920px] items-center justify-between gap-6 px-8">
        <div className="flex items-center gap-4">
          <Logo />
          <div>
            <p className="text-brand font-bold text-onDark">Планирование отпусков</p>
            <p className="mt-0.5 text-cell text-onDark-muted">Кабинет администратора</p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <button
            type="button"
            className="flex h-10 items-center gap-2 rounded-control bg-dark-elevated px-3 text-onDark transition-colors hover:bg-dark-pill"
            aria-label={`Год кампании ${mockCampaign.year}`}
          >
            <CalendarDays aria-hidden size={18} strokeWidth={1.5} className="text-accent" />
            <span className="text-button font-semibold">{mockCampaign.year}</span>
            <ChevronDown
              aria-hidden
              size={16}
              strokeWidth={1.8}
              className="text-onDark-muted"
            />
          </button>

          <button
            type="button"
            className="relative flex h-10 w-10 items-center justify-center rounded-pill bg-dark-elevated text-onDark transition-colors hover:bg-dark-pill"
            aria-label="Уведомления, 2 новых"
          >
            <Bell aria-hidden size={20} strokeWidth={1.5} />
            <span className="absolute -top-1.5 -right-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-pill bg-accent px-1 text-[11px] leading-none font-bold text-ink">
              2
            </span>
          </button>

          <div className="flex items-center gap-3">
            <span
              className="flex h-10 w-10 items-center justify-center rounded-pill bg-accent text-button font-bold text-ink"
              aria-hidden
            >
              {initials(userName)}
            </span>
            <div className="hidden sm:block">
              <p className="text-cell font-bold text-onDark">{userName}</p>
              <p className="mt-0.5 text-micro text-onDark-muted">
                {user ? roleLabels[user.role] : "Не авторизован"}
              </p>
            </div>
          </div>

          {user ? (
            <button
              type="button"
              onClick={signOut}
              className="flex h-10 w-10 items-center justify-center rounded-pill text-onDark-muted transition-colors hover:bg-dark-elevated hover:text-onDark"
              aria-label="Выйти"
              title="Выйти"
            >
              <LogOut aria-hidden size={16} strokeWidth={1.5} />
            </button>
          ) : null}
        </div>
      </div>

      <div className="h-[3px] w-full bg-accent" />
    </header>
  );
}
