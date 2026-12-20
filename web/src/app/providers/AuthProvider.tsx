import { QueryClientContext } from "@tanstack/react-query";
import { useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import {
  clearAuthTokens,
  getAccessToken,
  getRefreshToken,
  setAuthTokens,
  setUnauthorizedHandler,
} from "@/shared/api/auth-storage";
import { api, refreshAuthSession } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import type {
  AccountResponse,
  AuthLoginRequest,
  AuthLogoutRequest,
  AuthRegisterRequest,
  AuthTokenResponse,
} from "@/shared/api/types";

import { AuthContext, type AuthContextValue, type AuthUser } from "./auth-context";

function mapAccountToAuthUser(account: AccountResponse): AuthUser {
  return {
    id: account.id,
    employeeId: account.employee_id,
    name: account.employee_full_name ?? account.email,
    email: account.email,
    systemRole: account.system_role,
  };
}

/** Провайдер JWT-аутентификации: восстанавливает сессию по refresh_token и синхронизирует 401. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useContext(QueryClientContext);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(getRefreshToken()));

  useEffect(() => {
    setUnauthorizedHandler(() => {
      queryClient?.clear();
      setUser(null);
    });
    return () => {
      setUnauthorizedHandler(null);
    };
  }, [queryClient]);

  useEffect(() => {
    const refreshToken = getRefreshToken();
    if (!refreshToken) {
      return;
    }

    let active = true;

    async function restoreSession() {
      try {
        if (!getAccessToken()) {
          await refreshAuthSession();
        }
        const account = await api.get<AccountResponse>(endpoints.auth.me);
        if (!active) return;
        setUser(mapAccountToAuthUser(account));
      } catch {
        if (!active) return;
        clearAuthTokens();
        queryClient?.clear();
        setUser(null);
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }

    void restoreSession();

    return () => {
      active = false;
    };
  }, [queryClient]);

  const signIn = useCallback(
    async (email: string, password: string, rememberMe: boolean) => {
      const response = await api.post<AuthTokenResponse>(endpoints.auth.login, {
        email,
        password,
      } satisfies AuthLoginRequest);

      queryClient?.clear();
      setAuthTokens({
        accessToken: response.access_token,
        refreshToken: response.refresh_token,
        rememberMe,
      });

      const nextUser = mapAccountToAuthUser(response.account);
      setUser(nextUser);
      setIsLoading(false);
      return nextUser;
    },
    [queryClient],
  );

  const registerByInvite = useCallback(
    async (inviteToken: string, password: string, rememberMe: boolean) => {
      const response = await api.post<AuthTokenResponse>(endpoints.auth.register, {
        invite_token: inviteToken,
        password,
      } satisfies AuthRegisterRequest);

      queryClient?.clear();
      setAuthTokens({
        accessToken: response.access_token,
        refreshToken: response.refresh_token,
        rememberMe,
      });

      const nextUser = mapAccountToAuthUser(response.account);
      setUser(nextUser);
      setIsLoading(false);
      return nextUser;
    },
    [queryClient],
  );

  const signOut = useCallback(async () => {
    const refreshToken = getRefreshToken();
    clearAuthTokens();
    queryClient?.clear();
    setUser(null);

    if (refreshToken) {
      try {
        await api.post<void>(endpoints.auth.logout, {
          refresh_token: refreshToken,
        } satisfies AuthLogoutRequest);
      } catch {
        // Локальный выход должен завершаться успешно даже при недоступности сервера.
      }
    }
  }, [queryClient]);

  const value = useMemo<AuthContextValue>(
    () => ({ user, isLoading, signIn, registerByInvite, signOut }),
    [user, isLoading, signIn, registerByInvite, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
