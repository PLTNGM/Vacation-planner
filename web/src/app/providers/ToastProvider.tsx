import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";

import { cn } from "@/shared/lib/cn";

import { ToastContext, type Toast, type ToastContextValue, type ToastTone } from "./toast-context";

const toneStripe: Record<ToastTone, string> = {
  success: "bg-accent",
  error: "bg-danger",
  info: "bg-ink",
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef(new Map<string, number>());

  const dismiss = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const notify = useCallback(
    (toast: Omit<Toast, "id">) => {
      const id = crypto.randomUUID();
      setToasts((current) => [...current, { ...toast, id }]);
      const timer = window.setTimeout(() => dismiss(id), 5000);
      timers.current.set(id, timer);
    },
    [dismiss],
  );

  const value = useMemo<ToastContextValue>(
    () => ({ toasts, notify, dismiss }),
    [toasts, notify, dismiss],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}

      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed right-6 bottom-6 z-50 flex w-[360px] max-w-[calc(100vw-48px)] flex-col gap-2"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="pointer-events-auto flex overflow-hidden rounded-button border border-line bg-surface"
          >
            <span className={cn("w-[3px] shrink-0", toneStripe[toast.tone])} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 px-4 py-3">
              <p className="text-body font-semibold text-ink">{toast.title}</p>
              {toast.description ? (
                <p className="text-caption text-muted">{toast.description}</p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              className="px-3 text-micro text-muted hover:text-ink"
              aria-label="Закрыть уведомление"
            >
              Закрыть
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
