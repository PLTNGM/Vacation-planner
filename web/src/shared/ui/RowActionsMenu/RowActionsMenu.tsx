import { MoreHorizontal } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { cn } from "@/shared/lib/cn";

export type RowMenuItem = {
  label: string;
  onClick: () => void;
  tone?: "default" | "danger";
};

type RowActionsMenuProps = {
  ariaLabel: string;
  items: RowMenuItem[];
};

const MENU_WIDTH = 236;
const ITEM_HEIGHT = 36;
const DIVIDER_HEIGHT = 9;
const MENU_PADDING = 16;

/**
 * Меню «⋯» строки таблицы. Рисуется в портале с `position: fixed`, поэтому
 * не обрезается прокруткой карточки; у нижнего края экрана раскрывается вверх.
 */
export function RowActionsMenu({ ariaLabel, items }: RowActionsMenuProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    if (!position) return;

    const close = () => setPosition(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };

    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [position]);

  const open = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;

    const hasDanger = items.some((item) => item.tone === "danger");
    const height = items.length * ITEM_HEIGHT + (hasDanger ? DIVIDER_HEIGHT : 0) + MENU_PADDING;

    const below = rect.bottom + 4;
    const top =
      below + height > window.innerHeight - 8
        ? Math.max(8, rect.top - height - 4)
        : below;
    const left = Math.min(
      window.innerWidth - MENU_WIDTH - 8,
      Math.max(8, rect.right - MENU_WIDTH),
    );

    setPosition({ top, left });
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={position !== null}
        onClick={(event) => {
          event.stopPropagation();
          if (position) {
            setPosition(null);
          } else {
            open();
          }
        }}
        className="inline-flex h-7 w-7 items-center justify-center rounded-badge text-muted hover:bg-surface-muted hover:text-ink"
      >
        <MoreHorizontal aria-hidden size={16} strokeWidth={1.6} />
      </button>

      {position
        ? createPortal(
            <>
              <div
                aria-hidden
                className="fixed inset-0 z-40"
                onClick={(event) => {
                  event.stopPropagation();
                  setPosition(null);
                }}
              />
              <div
                role="menu"
                style={{ top: position.top, left: position.left, width: MENU_WIDTH }}
                className="fixed z-50 rounded-button border border-line bg-surface p-2 shadow-sm"
                onClick={(event) => event.stopPropagation()}
              >
                {items.map((item, index) => (
                  <Fragment key={item.label}>
                    {item.tone === "danger" && index > 0 ? (
                      <div className="my-1 h-px bg-line-soft" />
                    ) : null}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={(event) => {
                        event.stopPropagation();
                        setPosition(null);
                        item.onClick();
                      }}
                      className={cn(
                        "flex h-9 w-full items-center rounded-control px-2.5 text-left text-[12px] hover:bg-surface-soft",
                        item.tone === "danger"
                          ? "font-semibold text-accent-deep"
                          : "font-medium text-ink",
                      )}
                    >
                      {item.label}
                    </button>
                  </Fragment>
                ))}
              </div>
            </>,
            document.body,
          )
        : null}
    </>
  );
}
