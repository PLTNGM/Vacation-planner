import { Bell, CalendarDays, Check, ChevronDown, LogOut, Menu, X } from "lucide-react";
import { useEffect, useMemo, useState, type RefObject } from "react";
import { Link, useNavigate } from "react-router-dom";

import { useAuth } from "@/app/providers/useAuth";
import { useSelectedYear } from "@/app/providers/useSelectedYear";
import {
  countUnreadNotifications,
  filterUnifiedNotifications,
  mapWorkflowNotification,
  resolveNotificationLinkForRole,
  useMarkAllFeedNotificationsReadMutation,
  useMarkFeedNotificationReadMutation,
  useWorkflowNotificationsQuery,
  type NotificationFilter,
  type UnifiedNotification,
} from "@/entities/notification";
import { getWorkspaceTitleForRole, roleLabels } from "@/shared/config/permissions";
import { cn } from "@/shared/lib/cn";
import { isOneOf, useSessionState } from "@/shared/lib/useSessionState";
import { Logo, LogoutConfirmModal } from "@/shared/ui";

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

export type AppHeaderProps = {
  menuOpen?: boolean;
  onToggleMenu?: () => void;
  menuButtonRef?: RefObject<HTMLButtonElement | null>;
};

export function AppHeader({ menuOpen = false, onToggleMenu, menuButtonRef }: AppHeaderProps = {}) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const { selectedYear, availableYears, setSelectedYear } = useSelectedYear();
  const userName = user?.name ?? "Гость";
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationFilter, setNotificationFilter] = useSessionState<NotificationFilter>(
    "vp:header:notification-filter",
    "all",
    isOneOf("all", "unread"),
  );
  const [yearMenuOpen, setYearMenuOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  const notificationsParams = { limit: 20 };
  const notificationsEnabled = Boolean(user);

  const {
    data: notificationsData,
    isLoading: notificationsLoading,
    isError: notificationsError,
  } = useWorkflowNotificationsQuery(notificationsParams, { enabled: notificationsEnabled });

  const markReadMutation = useMarkFeedNotificationReadMutation();
  const markAllReadMutation = useMarkAllFeedNotificationsReadMutation();

  const notifications = useMemo<UnifiedNotification[]>(
    () =>
      (notificationsData?.items ?? []).map((item) => {
        const mapped = mapWorkflowNotification(item);
        return {
          ...mapped,
          link: resolveNotificationLinkForRole(mapped, user?.systemRole),
        };
      }),
    [notificationsData?.items, user?.systemRole],
  );
  const unreadCount = notificationsData?.unread_count ?? countUnreadNotifications(notifications);
  const filteredNotifications = useMemo(
    () => filterUnifiedNotifications(notifications, notificationFilter),
    [notifications, notificationFilter],
  );

  const openNotification = (notification: UnifiedNotification) => {
    if (!notification.isRead) {
      markReadMutation.mutate(notification.id);
    }
    setNotificationsOpen(false);
    navigate(notification.link);
  };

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
      <div className="mx-auto flex h-16 w-full max-w-[1920px] items-center justify-between gap-3 px-4 sm:gap-6 xl:h-[80px]">
        <div className="flex min-w-0 items-center gap-2 lg:gap-4">
          {onToggleMenu ? (
            <button
              ref={menuButtonRef}
              type="button"
              onClick={onToggleMenu}
              aria-label={menuOpen ? "Закрыть меню" : "Открыть меню"}
              aria-expanded={menuOpen}
              aria-controls="mobile-nav-drawer"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-dark-elevated text-onDark transition-colors hover:bg-dark-pill lg:hidden"
            >
              {menuOpen ? (
                <X aria-hidden size={20} strokeWidth={1.6} />
              ) : (
                <Menu aria-hidden size={20} strokeWidth={1.6} />
              )}
            </button>
          ) : null}
          <Logo />
          <div className="hidden min-w-0 md:block">
            <p className="text-[15px] font-bold leading-[18px] text-onDark lg:text-brand">
              Планирование отпусков
            </p>
            <p className="mt-0.5 text-[11px] leading-[14px] text-onDark-muted lg:text-cell">
              {getWorkspaceTitleForRole(user?.systemRole)}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 lg:gap-4">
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
              <ChevronDown aria-hidden size={16} strokeWidth={1.8} className="text-onDark-muted" />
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
                "absolute right-0 top-full z-50 mt-2 w-[140px] origin-top-right rounded-card border border-white/10 bg-dark-elevated p-1.5 transition-[opacity,transform] duration-200 ease-out",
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
              aria-label={unreadCount > 0 ? `Уведомления, ${unreadCount} новых` : "Уведомления"}
              aria-expanded={notificationsOpen}
              onClick={() => {
                setYearMenuOpen(false);
                setNotificationsOpen((current) => !current);
              }}
            >
              <Bell aria-hidden size={20} strokeWidth={1.5} />
              {unreadCount > 0 ? (
                <span className="absolute -right-1.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-pill bg-accent px-1 text-[11px] font-bold leading-none text-ink">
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
                "absolute right-0 top-full z-50 mt-2 w-[min(360px,calc(100vw-2rem))] origin-top-right rounded-card border border-white/10 bg-dark-elevated p-2 transition-[opacity,transform] duration-200 ease-out",
                notificationsOpen
                  ? "pointer-events-auto translate-y-0 scale-100 opacity-100"
                  : "pointer-events-none -translate-y-1 scale-95 opacity-0",
              )}
            >
              <div className="flex items-center justify-between gap-2 px-3 pb-1.5 pt-2">
                <p className="text-[14px] font-bold leading-[18px] text-onDark">Уведомления</p>
                {user ? (
                  <button
                    type="button"
                    disabled={unreadCount === 0 || markAllReadMutation.isPending}
                    onClick={() => {
                      markAllReadMutation.mutate();
                    }}
                    className="text-[12px] font-semibold leading-[16px] text-accent transition-opacity hover:underline disabled:cursor-default disabled:no-underline disabled:opacity-45"
                  >
                    Прочитать все
                  </button>
                ) : null}
              </div>

              <div
                role="tablist"
                aria-label="Фильтр уведомлений"
                className="flex gap-1.5 px-3 pb-2"
              >
                {(
                  [
                    { value: "all", label: "Все" },
                    { value: "unread", label: "Непрочитанные" },
                  ] as const
                ).map((option) => {
                  const active = notificationFilter === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setNotificationFilter(option.value)}
                      className={cn(
                        "inline-flex h-7 items-center rounded-[8px] px-2.5 text-[11px] font-semibold leading-[14px] transition-colors",
                        active
                          ? "bg-accent text-ink"
                          : "bg-dark-elevated text-onDark-muted hover:text-onDark",
                      )}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>

              {filteredNotifications.length > 0 ? (
                <ul className="scrollbar-subtle flex max-h-[320px] flex-col overflow-y-auto">
                  {filteredNotifications.map((notification) => (
                    <li key={notification.id}>
                      <button
                        type="button"
                        onClick={() => openNotification(notification)}
                        className="w-full rounded-control px-3 py-2.5 text-left transition-colors hover:bg-dark-pill"
                      >
                        <div className="flex items-baseline justify-between gap-3">
                          <p
                            className={cn(
                              "flex items-center gap-2 text-[13px] font-semibold leading-[17px]",
                              notification.isRead ? "text-onDark-muted" : "text-onDark",
                            )}
                          >
                            {!notification.isRead ? (
                              <span
                                aria-hidden
                                className="h-1.5 w-1.5 shrink-0 rounded-pill bg-accent"
                              />
                            ) : null}
                            <span>{notification.title}</span>
                          </p>
                          <span className="shrink-0 text-[11px] leading-[14px] text-faint">
                            {formatNotificationDate(notification.createdAt)}
                          </span>
                        </div>
                        <p className="mt-1 text-[12px] leading-[16px] text-onDark-muted">
                          {notification.text}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}

              <p className="mt-1 border-t border-white/10 px-3 pb-1 pt-2 text-[11.5px] leading-[15px] text-onDark-muted">
                {notificationsLoading
                  ? "Загрузка уведомлений..."
                  : notificationsError
                    ? "Не удалось загрузить уведомления"
                    : notifications.length === 0
                      ? "Новых уведомлений нет"
                      : notificationFilter === "unread" && filteredNotifications.length === 0
                        ? "Непрочитанных уведомлений нет"
                        : unreadCount === 0
                          ? "Все уведомления прочитаны"
                          : `Непрочитанных уведомлений: ${unreadCount}`}
              </p>

              <div className="border-t border-white/10 px-3 pb-1 pt-2">
                <Link
                  to="/notifications"
                  onClick={() => setNotificationsOpen(false)}
                  className="text-[12px] font-semibold leading-[16px] text-accent hover:underline"
                >
                  Открыть центр уведомлений
                </Link>
              </div>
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
              onClick={() => {
                setNotificationsOpen(false);
                setYearMenuOpen(false);
                setLogoutConfirmOpen(true);
              }}
              className={cn(
                "h-10 w-10 items-center justify-center rounded-pill text-onDark-muted transition-colors hover:bg-dark-elevated hover:text-onDark",
                onToggleMenu ? "hidden sm:flex" : "flex",
              )}
              aria-label="Выйти"
              title="Выйти"
            >
              <LogOut aria-hidden size={16} strokeWidth={1.5} />
            </button>
          ) : null}
        </div>
      </div>

      <div className="h-[3px] w-full bg-accent" />

      <LogoutConfirmModal
        open={logoutConfirmOpen}
        onCancel={() => setLogoutConfirmOpen(false)}
        onConfirm={() => {
          setLogoutConfirmOpen(false);
          void signOut();
        }}
      />
    </header>
  );
}
