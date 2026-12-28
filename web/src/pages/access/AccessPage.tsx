import { useMemo, useState } from "react";

import { useAuth } from "@/app/providers/useAuth";
import { useToast } from "@/app/providers/useToast";
import { useAllAccountsQuery, useUpdateAccountMutation } from "@/entities/account";
import { useAllControlGroupsQuery } from "@/entities/control-group";
import { useDepartmentsQuery } from "@/entities/department";
import {
  AccessCard,
  AccessTableCard,
  formatScopeLabel,
  getAccountDisplayName,
  scopeFromAccount,
} from "@/features/access-manage";
import { isApiError } from "@/shared/api/errors";
import type { AccountResponse } from "@/shared/api/types";
import { pluralize } from "@/shared/lib/format";
import { isString, useSessionState } from "@/shared/lib/useSessionState";
import { useDebouncedValue } from "@/shared/lib/useDebouncedValue";
import { Button, EmptyState } from "@/shared/ui";

/**
 * A11 — «Пользователи и доступы» (`/admin/access`).
 * Слева — поиск и таблица учётных записей, справа — карточка доступа выбранного
 * пользователя: системная роль, область ответственности, статус и сброс пароля.
 */
export function AccessPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const isAdmin = user?.systemRole === "admin";

  const [query, setQuery] = useSessionState("vp:access:query", "", isString);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [cardVersion, setCardVersion] = useState(0);

  const debouncedQuery = useDebouncedValue(query, 300);
  const normalizedQuery = debouncedQuery.trim();

  const accountsQuery = useAllAccountsQuery(
    { q: normalizedQuery || undefined },
    { enabled: isAdmin },
  );
  const allAccountsQuery = useAllAccountsQuery({}, { enabled: isAdmin });
  const departmentsQuery = useDepartmentsQuery("all");
  const groupsQuery = useAllControlGroupsQuery({ status: "all" }, { enabled: isAdmin });
  const updateAccountMutation = useUpdateAccountMutation();

  const accounts = useMemo(() => accountsQuery.data?.items ?? [], [accountsQuery.data?.items]);
  const total = accountsQuery.data?.total ?? accounts.length;
  const departments = useMemo(() => departmentsQuery.data ?? [], [departmentsQuery.data]);
  const groups = useMemo(() => groupsQuery.data?.items ?? [], [groupsQuery.data?.items]);

  const selectedAccount = useMemo(
    () => accounts.find((account) => account.id === selectedId) ?? accounts[0] ?? null,
    [accounts, selectedId],
  );

  const scopeLabelFor = (account: AccountResponse) =>
    formatScopeLabel(scopeFromAccount(account), {
      departments,
      groups,
    });

  const handleToggleActive = async (account: AccountResponse) => {
    const displayName = getAccountDisplayName(account);
    if (account.is_active) {
      const allAccounts = allAccountsQuery.data?.items ?? [];
      const activeAdmins = allAccounts.filter(
        (item) => item.is_active && item.system_role === "admin",
      );
      if (account.system_role === "admin" && activeAdmins.length <= 1) {
        notify({
          title: "Нельзя заблокировать последнего администратора",
          description:
            "Сначала назначьте другого активного администратора, чтобы сохранить доступ к системе.",
          tone: "error",
        });
        return;
      }
    }

    try {
      await updateAccountMutation.mutateAsync({
        accountId: account.id,
        payload: { is_active: !account.is_active },
      });
      if (account.id === selectedAccount?.id) {
        setCardVersion((value) => value + 1);
      }
      notify({
        title: account.is_active ? "Доступ заблокирован" : "Доступ восстановлен",
        description: displayName,
        tone: "success",
      });
    } catch (error) {
      notify({
        title: "Не удалось изменить статус доступа",
        description: isApiError(error)
          ? error.message
          : "Попробуйте повторить позже.",
        tone: "error",
      });
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="shrink-0">
        <h1 className="text-[30px] leading-[36px] font-bold tracking-[-0.01em] text-ink">
          Пользователи и доступы
        </h1>
        <p className="mt-2 text-[13.5px] leading-[16px] text-muted">
          Учётные записи и системные роли · {total}{" "}
          {pluralize(total, ["сотрудник", "сотрудника", "сотрудников"])}
        </p>
      </header>

      <div className="mt-5 grid min-h-0 flex-1 gap-5 xl:grid-cols-[minmax(0,1010px)_minmax(340px,506px)]">
        <AccessTableCard
          accounts={accounts}
          total={total}
          query={query}
          onQueryChange={setQuery}
          selectedId={selectedAccount?.id ?? null}
          onSelect={(account) => setSelectedId(account.id)}
          scopeLabelFor={scopeLabelFor}
          onToggleActive={(account) => {
            void handleToggleActive(account);
          }}
          isLoading={accountsQuery.isLoading}
          isError={accountsQuery.isError}
          errorMessage={isApiError(accountsQuery.error) ? accountsQuery.error.message : undefined}
          onRetry={() => {
            void accountsQuery.refetch();
          }}
        />

        {selectedAccount ? (
          <AccessCard
            key={`${selectedAccount.id}:${cardVersion}`}
            account={selectedAccount}
            departments={departments}
            groups={groups}
          />
        ) : (
          <section
            aria-label="Карточка доступа"
            className="flex min-h-0 min-w-0 items-center justify-center rounded-card border border-line bg-surface px-6"
          >
            {accountsQuery.isLoading ? (
              <p className="text-caption text-muted">Загрузка карточки доступа…</p>
            ) : (
              <EmptyState
                title="Выберите пользователя"
                description="Нажмите на строку в таблице, чтобы открыть карточку доступа."
                action={
                  accountsQuery.isError ? (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        void accountsQuery.refetch();
                      }}
                    >
                      Повторить
                    </Button>
                  ) : undefined
                }
              />
            )}
          </section>
        )}
      </div>
    </div>
  );
}
