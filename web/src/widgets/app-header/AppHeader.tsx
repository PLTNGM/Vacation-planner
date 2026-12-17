import { Bell, CalendarDays, Check, ChevronDown, LogOut } from "lucide-react";
import { useEffect, useState } from "react";

import { useAuth } from "@/app/providers/useAuth";
import { useSelectedYear } from "@/app/providers/useSelectedYear";
import {
  useMarkAllNotificationsReadMutation,
  useMarkNotificationReadMutation,
  useNotificationsQuery,
} from "@/entities/notification";
import { getWorkspaceTitleForRole, roleLabels } from "@/shared/config/permissions";
import { cn } from "@/shared/lib/cn";
import { Logo } from "@/shared/ui";

function initials(name: string): string {
  return name
    .split(" ")
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

function formatNotificationDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function AppHeader() {
  const { user, signOut } = useAuth();
  const { selectedYear, availableYears, setSelectedYear } = useSelectedYear();
  const userName = user?.name ?? "Гость";
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [yearMenuOpen, setYearMenuOpen] = useState(false);

  const notificationsParams =
    user?.employeeId != null
      ? { recipient_employee_id: user.employeeId, limit: 20 }
      : { limit: 20 };
  const notificationsEnabled =
    Boolean(user) && (user?.systemRole !== "employee" || user.employeeId !== null);

  const {
    data: notificationsData,
    isLoading: notificationsLoading,
    isError: notificationsError,
  } = useNotificationsQuery(notificationsParams, { enabled: notificationsEnabled });

  const markReadMutation = useMarkNotificationReadMutation();
  const markAllReadMutation = useMarkAllNotificationsReadMutation();

  const notifications = notificationsData?.items ?? [];
  const unreadCount = notificationsData?.unread_count ?? 0;

  useEffect(() => {
    if (!notificationsOpen && !yearMenuOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setNotificationsOpen(false);
        setYearMenuOpen(false);
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [notificationsOpen, yearMenuOpen]);

  return (
    <header className="relative bg-ink">
      <div className="mx-auto flex h-[80px] w-full max-w-[1920px] items-center justify-between gap-6 px-8">
        <div className="flex items-center gap-4">
          <Logo />
          <div>
            <p className="text-brand font-bold text-onDark">Планирование отпусков</p>
            <p className="mt-0.5 text-cell text-onDark-muted">
              {getWorkspaceTitleForRole(user?.systemRole)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="relative">
            <button
              type="button"
              className="flex h-10 items-center gap-2 rounded-control bg-dark-elevated px-3 text-onDark transition-colors hover:bg-dark-pill"
              aria-label={`Год ${selectedYear}`}
              aria-expanded={yearMenuOpen}
              aria-haspopup="menu"
              onClick={() => {
                setNotificationsOpen(false);
                setYearMenuOpen((current) => !current);
              }}
            >
              <CalendarDays aria-hidden size={18} strokeWidth={1.5} className="text-accent" />
              <span className="text-button font-semibold">{selectedYear}</span>
              <ChevronDown
                aria-hidden
                size={16}
                strokeWidth={1.8}
                className="text-onDark-muted"
              />
            </button>

            {yearMenuOpen ? (
              <div
                aria-hidden
                className="fixed inset-0 z-40"
                onClick={() => setYearMenuOpen(false)}
              />
            ) : null}

            <div
              role="menu"
              aria-label="Выбор года"
              aria-hidden={!yearMenuOpen}
              className={cn(
                "absolute top-full right-0 z-50 mt-2 w-[140px] origin-top-right rounded-card border border-white/10 bg-dark-elevated p-1.5 transition-[opacity,transform] duration-200 ease-out",
                yearMenuOpen
                  ? "pointer-events-auto translate-y-0 scale-100 opacity-100"
                  : "pointer-events-none -translate-y-1 scale-95 opacity-0",
              )}
            >
              {availableYears.map((year) => {
                const isSelected = year === selectedYear;
                return (
                  <button
                    key={year}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isSelected}
                    onClick={() => {
                      setSelectedYear(year);
                      setYearMenuOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-center justify-between rounded-control px-3 py-2 text-left text-button transition-colors hover:bg-dark-pill",
                      isSelected ? "font-bold text-accent" : "font-medium text-onDark",
                    )}
                  >
                    <span>{year}</span>
                    {isSelected ? <Check aria-hidden size={14} strokeWidth={2} /> : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="relative">
            <button
              type="button"
              className="relative flex h-10 w-10 items-center justify-center rounded-pill bg-dark-elevated text-onDark transition-colors hover:bg-dark-pill"
              aria-label={
                unreadCount > 0 ? `Уведомления, ${unreadCount} новых` : "Уведомления"
              }
              aria-expanded={notificationsOpen}
              onClick={() => {
                setYearMenuOpen(false);
                setNotificationsOpen((current) => !current);
              }}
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
              <div className="flex items-center justify-between gap-2 px-3 pt-2 pb-1.5">
                <p className="text-[14px] leading-[18px] font-bold text-onDark">Уведомления</p>
                {user?.employeeId != null ? (
                  <button
                    type="button"
                    disabled={unreadCount === 0 || markAllReadMutation.isPending}
                    onClick={() => {
                      if (user.employeeId != null) {
                        markAllReadMutation.mutate({ recipient_employee_id: user.employeeId });
                      }
                    }}
                    className="text-[12px] leading-[16px] font-semibold text-accent transition-opacity hover:underline disabled:cursor-default disabled:opacity-45 disabled:no-underline"
                  >
                    Прочитать все
                  </button>
                ) : null}
              </div>

              {notifications.length > 0 ? (
                <ul className="scrollbar-subtle flex max-h-[320px] flex-col overflow-y-auto">
                  {notifications.map((notification) => (
                    <li key={notification.id}>
                      <button
                        type="button"
                        onClick={() => {
                          if (!notification.is_read) {
                            markReadMutation.mutate(notification.id);
                          }
                        }}
                        className="w-full rounded-control px-3 py-2.5 text-left transition-colors hover:bg-dark-pill"
                      >
                        <div className="flex items-baseline justify-between gap-3">
                          <p
                            className={cn(
                              "flex items-center gap-2 text-[13px] leading-[17px] font-semibold",
                              notification.is_read ? "text-onDark-muted" : "text-onDark",
                            )}
                          >
                            {!notification.is_read ? (
                              <span
                                aria-hidden
                                className="h-1.5 w-1.5 shrink-0 rounded-pill bg-accent"
                              />
                            ) : null}
                            <span>
                              {notification.control_group_name} · {notification.role_name}
                            </span>
                          </p>
                          <span className="shrink-0 text-[11px] leading-[14px] text-faint">
                            {formatNotificationDate(notification.created_at)}
                          </span>
                        </div>
                        <p className="mt-1 text-[12px] leading-[16px] text-onDark-muted">
                          {notification.message}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}

              <p className="mt-1 border-t border-white/10 px-3 pt-2 pb-1 text-[11.5px] leading-[15px] text-onDark-muted">
                {notificationsLoading
                  ? "Загрузка уведомлений..."
                  : notificationsError
                    ? "Не удалось загрузить уведомления"
                    : notifications.length === 0
                      ? "Новых уведомлений нет"
                      : unreadCount === 0
                        ? "Все уведомления прочитаны"
                        : `Непрочитанных уведомлений: ${unreadCount}`}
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
