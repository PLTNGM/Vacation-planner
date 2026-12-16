import { Bell, CalendarDays, ChevronDown, LogOut } from "lucide-react";
import { useEffect, useState } from "react";

import { useAuth } from "@/app/providers/useAuth";
import { mockCampaign } from "@/mocks/dashboard";
import { mockNotifications, mockUnreadNotifications } from "@/mocks/notifications";
import { roleLabels } from "@/shared/config/permissions";
import { cn } from "@/shared/lib/cn";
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
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const unreadCount = mockUnreadNotifications;

  useEffect(() => {
    if (!notificationsOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setNotificationsOpen(false);
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [notificationsOpen]);

  return (
    <header className="relative bg-ink">
      <div className="mx-auto flex h-[80px] w-full max-w-[1920px] items-center justify-between gap-6 px-8">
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

          <div className="relative">
            <button
              type="button"
              className="relative flex h-10 w-10 items-center justify-center rounded-pill bg-dark-elevated text-onDark transition-colors hover:bg-dark-pill"
              aria-label={
                unreadCount > 0
                  ? `Уведомления, ${unreadCount} новых`
                  : "Уведомления"
              }
              aria-expanded={notificationsOpen}
              onClick={() => setNotificationsOpen((current) => !current)}
            >
              <Bell aria-hidden size={20} strokeWidth={1.5} />
              {unreadCount > 0 ? (
                <span className="absolute -top-1.5 -right-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-pill bg-accent px-1 text-[11px] leading-none font-bold text-ink">
                  {unreadCount}
                </span>
              ) : null}
            </button>

            {notificationsOpen ? (
              <div
                aria-hidden
                className="fixed inset-0 z-40"
                onClick={() => setNotificationsOpen(false)}
              />
            ) : null}

            <div
              aria-hidden={!notificationsOpen}
              className={cn(
                "absolute top-full right-0 z-50 mt-2 w-[360px] origin-top-right rounded-card border border-white/10 bg-dark-elevated p-2 transition-[opacity,transform] duration-200 ease-out",
                notificationsOpen
                  ? "pointer-events-auto translate-y-0 scale-100 opacity-100"
                  : "pointer-events-none -translate-y-1 scale-95 opacity-0",
              )}
            >
              <p className="px-3 pt-2 pb-1.5 text-[14px] leading-[18px] font-bold text-onDark">
                Уведомления
              </p>

              <ul className="flex flex-col">
                {mockNotifications.map((notification) => (
                  <li
                    key={notification.id}
                    className="rounded-control px-3 py-2.5 hover:bg-dark-pill"
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-[13px] leading-[17px] font-semibold text-onDark">
                        {notification.title}
                      </p>
                      <span className="shrink-0 text-[11px] leading-[14px] text-faint">
                        {notification.time}
                      </span>
                    </div>
                    <p className="mt-1 text-[12px] leading-[16px] text-onDark-muted">
                      {notification.description}
                    </p>
                  </li>
                ))}
              </ul>

              <p className="mt-1 border-t border-white/10 px-3 pt-2 pb-1 text-[11.5px] leading-[15px] text-onDark-muted">
                Новых уведомлений нет
              </p>
            </div>
          </div>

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
                {user ? roleLabels[user.systemRole] : "Не авторизован"}
              </p>
            </div>
          </div>

          {user ? (
            <button
              type="button"
              onClick={() => void signOut()}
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
