import { X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Outlet, useLocation } from "react-router-dom";

import { AdminSidebar, AdminSidebarContent } from "@/widgets/admin-sidebar";
import { AppHeader } from "@/widgets/app-header";
import { Logo } from "@/shared/ui";

export function AppShell() {
  const location = useLocation();
  const [menuState, setMenuState] = useState({ open: false, path: location.pathname });
  const menuOpen = menuState.open && menuState.path === location.pathname;
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(false);

  if (menuState.open && menuState.path !== location.pathname) {
    setMenuState({ open: false, path: location.pathname });
  }

  const closeMenu = useCallback(() => {
    setMenuState((current) => ({ ...current, open: false, path: location.pathname }));
  }, [location.pathname]);

  const toggleMenu = useCallback(() => {
    setMenuState((current) => ({
      open: !current.open,
      path: location.pathname,
    }));
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        menuButtonRef.current?.focus();
      }
      return;
    }
    wasOpenRef.current = true;
    drawerRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeMenu();
      }
    };
    document.addEventListener("keydown", onKeyDown);

    const mediaQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(min-width: 1024px)")
        : null;
    const onMediaChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        closeMenu();
      }
    };
    mediaQuery?.addEventListener("change", onMediaChange);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      mediaQuery?.removeEventListener("change", onMediaChange);
    };
  }, [menuOpen, closeMenu]);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-page">
      <AppHeader
        menuOpen={menuOpen}
        onToggleMenu={toggleMenu}
        menuButtonRef={menuButtonRef}
      />

      <div className="mx-auto flex min-h-0 w-full max-w-[1920px] flex-1 items-stretch gap-4 pt-4 pr-1 pb-4 pl-4 xl:pt-6 xl:pb-6">
        <AdminSidebar />
        <main className="scrollbar-subtle flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto pr-3">
          <Outlet />
        </main>
      </div>

      {menuOpen
        ? createPortal(
            <div className="fixed inset-0 z-50 lg:hidden">
              <div
                aria-hidden
                className="absolute inset-0 bg-[color:var(--color-overlay)]"
                onClick={closeMenu}
              />
              <div
                ref={drawerRef}
                id="mobile-nav-drawer"
                role="dialog"
                aria-modal="true"
                aria-label="Навигация"
                tabIndex={-1}
                className="absolute inset-y-0 left-0 flex w-[284px] max-w-[85vw] flex-col overflow-hidden rounded-r-card border-r border-line bg-surface shadow-xl outline-none"
              >
                <div className="flex h-16 shrink-0 items-center justify-between bg-ink px-4">
                  <Logo size={38} />
                  <button
                    type="button"
                    onClick={closeMenu}
                    aria-label="Закрыть навигацию"
                    className="flex h-10 w-10 items-center justify-center rounded-pill text-onDark-muted transition-colors hover:bg-dark-elevated hover:text-onDark"
                  >
                    <X aria-hidden size={20} strokeWidth={1.6} />
                  </button>
                </div>
                <AdminSidebarContent
                  onNavigate={closeMenu}
                  showUserFooter
                  className="pt-3"
                />
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
