import type { AccountResponse } from "@/shared/api/types";
import { roleLabels, type SystemRole } from "@/shared/config/permissions";
import { cn } from "@/shared/lib/cn";
import { Button, EmptyState, RowActionsMenu, SearchInput, Skeleton } from "@/shared/ui";

import { AVATAR_PALETTE, getAccountDisplayName, getInitials } from "../model/access";

const GRID_COLUMNS =
  "xl:grid-cols-[minmax(0,350fr)_minmax(0,200fr)_minmax(0,210fr)_minmax(0,170fr)_26px] 2xl:grid-cols-[minmax(0,316fr)_minmax(0,240fr)_minmax(0,210fr)_minmax(0,170fr)_26px]";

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
      className="flex min-w-0 flex-col rounded-card border border-line bg-surface xl:col-start-1 xl:row-start-2 xl:min-h-0"
    >
      <header className="flex shrink-0 flex-col gap-3 px-4 pt-4 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:gap-4 xl:px-6 xl:pt-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 id="access-users-title" className="text-[18px] font-bold leading-[22px] text-ink">
              Пользователи
            </h2>
            <span className="inline-flex h-[22px] min-w-[44px] items-center justify-center rounded-pill bg-accent-soft px-2.5 text-[11px] font-bold leading-[13px] text-ink">
              {total}
            </span>
          </div>
          <p className="mt-1 text-[11.5px] leading-[14px] text-muted">
            Доступ и область ответственности
          </p>
        </div>

        <SearchInput
          containerClassName="w-full sm:mr-2.5 sm:-mt-1.5 sm:w-auto"
          className="h-9 w-full bg-surface-soft text-[11.5px] sm:w-[280px]"
          placeholder="Поиск по ФИО или e-mail"
          aria-label="Поиск по ФИО или e-mail"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
        />
      </header>

      <div
        className={cn(
          "mt-8 hidden shrink-0 whitespace-nowrap border-b border-line-soft pb-2 text-table-head font-bold uppercase tracking-[0.06em] text-faint xl:grid xl:items-center xl:px-6",
          GRID_COLUMNS,
        )}
      >
        <span>Пользователь</span>
        <span>Роль</span>
        <span>Область</span>
        <span>Статус</span>
        <span className="sr-only">Действия</span>
      </div>

      <div className="xl:scrollbar-subtle mt-3 flex flex-col border-t border-line-soft xl:mt-0 xl:min-h-0 xl:flex-1 xl:overflow-y-auto xl:border-t-0">
        {isLoading ? (
          <div aria-label="Загрузка списка пользователей" className="flex flex-col">
            {Array.from({ length: 9 }).map((_, index) => (
              <div key={index} className="relative">
                <div
                  className={cn(
                    "grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2.5 px-4 py-3.5 xl:h-[74px] xl:items-center xl:gap-0 xl:px-6",
                    GRID_COLUMNS,
                  )}
                >
                  <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-3 xl:col-auto xl:row-auto">
                    <Skeleton className="h-8 w-8 rounded-pill" />
                    <div className="min-w-0 flex-1">
                      <Skeleton className="h-4 w-36 max-w-full" />
                      <Skeleton className="mt-1.5 h-3 w-44 max-w-full" />
                    </div>
                  </div>
                  <div className="col-span-2 row-start-2 flex flex-wrap items-center gap-2 xl:contents">
                    <Skeleton className="h-6 w-[120px] rounded-pill xl:col-start-2" />
                    <Skeleton className="hidden h-3.5 w-28 xl:col-start-3 xl:block" />
                    <Skeleton className="h-6 w-[110px] rounded-pill xl:col-start-4" />
                  </div>
                  <Skeleton className="col-start-2 row-start-1 ml-auto h-7 w-7 self-center xl:col-start-5 xl:row-auto" />
                </div>
                <span className="absolute bottom-0 left-4 right-4 h-px bg-line-soft xl:left-6 xl:right-6" />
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
                    <div
                      className={cn(
                        "grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2.5 px-4 py-3.5 xl:h-[74px] xl:items-center xl:gap-0 xl:px-6",
                        GRID_COLUMNS,
                      )}
                    >
                      <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-3 xl:col-auto xl:row-auto">
                        <span
                          aria-hidden
                          className={cn(
                            "flex h-8 w-8 shrink-0 items-center justify-center rounded-pill text-[10.5px] font-semibold leading-[13px]",
                            palette.background,
                            palette.text,
                          )}
                        >
                          {initials}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-[12.5px] font-semibold leading-[15px] text-ink">
                            {displayName}
                          </span>
                          <span className="mt-1 block truncate text-[10.5px] leading-[13px] text-faint">
                            {account.email}
                          </span>
                        </span>
                      </div>

                      <div className="col-span-2 row-start-2 flex flex-wrap items-center gap-2 xl:contents">
                        <span className="xl:col-start-2">
                          <span
                            className={cn(
                              "inline-flex h-6 items-center justify-center whitespace-nowrap rounded-[12px] px-1.5 text-[10.5px] font-semibold leading-[14px] 2xl:w-[120px] 2xl:px-2",
                              ROLE_CHIP_CLASSES[account.system_role],
                            )}
                          >
                            {roleLabels[account.system_role]}
                          </span>
                        </span>

                        <span
                          className={cn(
                            "order-last min-w-0 basis-full truncate text-[11.5px] leading-[14px] xl:order-none xl:col-start-3 xl:basis-auto xl:pr-4",
                            scopeLabel === "—" ? "text-faint" : "text-ink-soft",
                          )}
                        >
                          {scopeLabel}
                        </span>

                        <span className="xl:col-start-4">
                          <span
                            className={cn(
                              "inline-flex h-6 items-center justify-center whitespace-nowrap rounded-[12px] px-1.5 text-[10.5px] font-semibold leading-[14px] 2xl:w-[110px] 2xl:px-2",
                              account.is_active
                                ? "bg-ink text-onDark"
                                : "bg-surface-muted text-muted",
                            )}
                          >
                            {account.is_active ? "Активен" : "Заблокирован"}
                          </span>
                        </span>
                      </div>

                      <span className="col-start-2 row-start-1 flex justify-end self-center xl:col-start-5 xl:row-auto">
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
                    <span className="absolute bottom-0 left-4 right-4 h-px bg-line-soft xl:left-6 xl:right-6" />
                  </li>
                );
              })}
            </ul>

            {accounts.length === 0 ? (
              <EmptyState
                className="py-12"
                title="Пользователи не найдены"
                description={
                  query.trim() ? "Измените поисковый запрос." : "Учётные записи ещё не созданы."
                }
              />
            ) : null}
          </>
        )}
      </div>

      <div aria-hidden className="mx-4 mt-3 h-px shrink-0 bg-line xl:mx-6" />
      <div className="h-4 shrink-0 xl:h-11" />
    </section>
  );
}
