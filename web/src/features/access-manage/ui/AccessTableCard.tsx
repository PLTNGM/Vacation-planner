import type { AccountResponse } from "@/shared/api/types";
import { roleLabels, type SystemRole } from "@/shared/config/permissions";
import { cn } from "@/shared/lib/cn";
import { Button, EmptyState, RowActionsMenu, SearchInput, Skeleton } from "@/shared/ui";

import { AVATAR_PALETTE, getAccountDisplayName, getInitials } from "../model/access";

const GRID =
  "grid grid-cols-[minmax(0,316fr)_minmax(0,240fr)_minmax(0,210fr)_minmax(0,170fr)_26px] items-center px-6";

const ROLE_CHIP_CLASSES: Record<SystemRole, string> = {
  admin: "bg-ink text-onDark",
  manager: "bg-accent-soft text-ink-soft",
  employee: "bg-surface-muted text-ink-soft",
};

type AccessTableCardProps = {
  accounts: AccountResponse[];
  total: number;
  query: string;
  onQueryChange: (value: string) => void;
  selectedId: number | null;
  onSelect: (account: AccountResponse) => void;
  scopeLabelFor: (account: AccountResponse) => string;
  onToggleActive: (account: AccountResponse) => void;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onRetry: () => void;
};

/** A11 · Карточка списка пользователей и доступов (`/admin/access`). */
export function AccessTableCard({
  accounts,
  total,
  query,
  onQueryChange,
  selectedId,
  onSelect,
  scopeLabelFor,
  onToggleActive,
  isLoading,
  isError,
  errorMessage,
  onRetry,
}: AccessTableCardProps) {
  return (
    <section
      aria-labelledby="access-users-title"
      className="flex min-h-0 min-w-0 flex-col rounded-card border border-line bg-surface"
    >
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-4 px-6 pt-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2
              id="access-users-title"
              className="text-[18px] leading-[22px] font-bold text-ink"
            >
              Пользователи
            </h2>
            <span className="inline-flex h-[22px] min-w-[44px] items-center justify-center rounded-pill bg-accent-soft px-2.5 text-[11px] leading-[13px] font-bold text-ink">
              {total}
            </span>
          </div>
          <p className="mt-1 text-[11.5px] leading-[14px] text-muted">
            Доступ и область ответственности
          </p>
        </div>

        <SearchInput
          className="mr-2.5 -mt-1.5 h-9 w-[280px] bg-surface-soft text-[11.5px]"
          placeholder="Поиск по ФИО или e-mail"
          aria-label="Поиск по ФИО или e-mail"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
        />
      </header>

      <div
        className={cn(
          GRID,
          "mt-8 shrink-0 border-b border-line-soft pb-2 text-table-head font-bold tracking-[0.06em] whitespace-nowrap text-faint uppercase",
        )}
      >
        <span>Пользователь</span>
        <span>Роль</span>
        <span>Область</span>
        <span>Статус</span>
        <span className="sr-only">Действия</span>
      </div>

      <div className="scrollbar-subtle flex min-h-0 flex-1 flex-col overflow-y-auto">
        {isLoading ? (
          <div aria-label="Загрузка списка пользователей" className="flex flex-col">
            {Array.from({ length: 9 }).map((_, index) => (
              <div key={index} className="relative h-[74px]">
                <div className={cn(GRID, "h-full")}>
                  <div className="flex items-center gap-3">
                    <Skeleton className="h-8 w-8 rounded-pill" />
                    <div className="min-w-0 flex-1">
                      <Skeleton className="h-4 w-36" />
                      <Skeleton className="mt-1.5 h-3 w-44" />
                    </div>
                  </div>
                  <Skeleton className="h-6 w-[120px] rounded-pill" />
                  <Skeleton className="h-3.5 w-28" />
                  <Skeleton className="h-6 w-[110px] rounded-pill" />
                  <Skeleton className="ml-auto h-7 w-7" />
                </div>
                <span className="absolute right-6 bottom-0 left-6 h-px bg-line-soft" />
              </div>
            ))}
          </div>
        ) : isError ? (
          <EmptyState
            className="py-12"
            title="Не удалось загрузить пользователей"
            description={errorMessage ?? "Проверьте соединение и попробуйте снова"}
            action={
              <Button variant="secondary" onClick={onRetry}>
                Повторить
              </Button>
            }
          />
        ) : (
          <>
            <ul aria-label="Пользователи и доступы" className="flex flex-col">
              {accounts.map((account, index) => {
                const displayName = getAccountDisplayName(account);
                const initials = getInitials(displayName);
                const palette = AVATAR_PALETTE[index % AVATAR_PALETTE.length]!;
                const selected = account.id === selectedId;
                const scopeLabel = scopeLabelFor(account);

                return (
                  <li
                    key={account.id}
                    className={cn(
                      "relative cursor-pointer transition-colors",
                      selected ? "bg-[#F3F3F1]" : "hover:bg-surface-soft",
                    )}
                    onClick={() => onSelect(account)}
                  >
                    <div className={cn(GRID, "h-[74px]")}>
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          aria-hidden
                          className={cn(
                            "flex h-8 w-8 shrink-0 items-center justify-center rounded-pill text-[10.5px] leading-[13px] font-semibold",
                            palette.background,
                            palette.text,
                          )}
                        >
                          {initials}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-[12.5px] leading-[15px] font-semibold text-ink">
                            {displayName}
                          </span>
                          <span className="mt-1 block truncate text-[10.5px] leading-[13px] text-faint">
                            {account.email}
                          </span>
                        </span>
                      </div>

                      <span>
                        <span
                          className={cn(
                            "inline-flex h-6 w-[120px] items-center justify-center rounded-[12px] px-2 text-[10.5px] leading-[14px] font-semibold whitespace-nowrap",
                            ROLE_CHIP_CLASSES[account.system_role],
                          )}
                        >
                          {roleLabels[account.system_role]}
                        </span>
                      </span>

                      <span
                        className={cn(
                          "truncate pr-4 text-[11.5px] leading-[14px]",
                          scopeLabel === "—" ? "text-faint" : "text-ink-soft",
                        )}
                      >
                        {scopeLabel}
                      </span>

                      <span>
                        <span
                          className={cn(
                            "inline-flex h-6 w-[110px] items-center justify-center rounded-[12px] px-2 text-[10.5px] leading-[14px] font-semibold whitespace-nowrap",
                            account.is_active
                              ? "bg-ink text-onDark"
                              : "bg-surface-muted text-muted",
                          )}
                        >
                          {account.is_active ? "Активен" : "Заблокирован"}
                        </span>
                      </span>

                      <span className="flex justify-end">
                        <RowActionsMenu
                          ariaLabel={`Действия: ${displayName}`}
                          items={[
                            {
                              label: "Открыть карточку доступа",
                              onClick: () => onSelect(account),
                            },
                            {
                              label: account.is_active
                                ? "Заблокировать доступ"
                                : "Разблокировать доступ",
                              tone: account.is_active ? "danger" : "default",
                              onClick: () => onToggleActive(account),
                            },
                          ]}
                        />
                      </span>
                    </div>
                    <span className="absolute right-6 bottom-0 left-6 h-px bg-line-soft" />
                  </li>
                );
              })}
            </ul>

            {accounts.length === 0 ? (
              <EmptyState
                className="py-12"
                title="Пользователи не найдены"
                description={
                  query.trim()
                    ? "Измените поисковый запрос."
                    : "Учётные записи ещё не созданы."
                }
              />
            ) : null}
          </>
        )}
      </div>

      <div aria-hidden className="mx-6 mt-3 h-px shrink-0 bg-line" />
      <div className="h-11 shrink-0" />
    </section>
  );
}
