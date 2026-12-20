import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderOptions } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";

import { AuthContext, type AuthContextValue, type AuthUser } from "@/app/providers/auth-context";
import { ToastProvider } from "@/app/providers/ToastProvider";
import { YearProvider } from "@/app/providers/YearProvider";

type RenderWithProvidersOptions = Omit<RenderOptions, "wrapper"> & {
  initialEntries?: string[];
  user?: AuthUser | null;
  authOverrides?: Partial<AuthContextValue>;
  yearEnabled?: boolean;
};

export function renderWithProviders(
  ui: ReactElement,
  {
    initialEntries,
    user = null,
    authOverrides,
    yearEnabled,
    ...options
  }: RenderWithProvidersOptions = {},
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const authValue: AuthContextValue = {
    user,
    isLoading: false,
    signIn: async () => {
      throw new Error("signIn mock is not configured");
    },
    registerByInvite: async () => {
      throw new Error("registerByInvite mock is not configured");
    },
    signOut: async () => {},
    ...authOverrides,
  };

  function Wrapper({ children }: { children: ReactNode }) {
    const content = (
      <AuthContext.Provider value={authValue}>
        <QueryClientProvider client={client}>
          <YearProvider enabled={yearEnabled}>
            <ToastProvider>{children}</ToastProvider>
          </YearProvider>
        </QueryClientProvider>
      </AuthContext.Provider>
    );

    if (initialEntries) {
      return <MemoryRouter initialEntries={initialEntries}>{content}</MemoryRouter>;
    }

    return content;
  }

  return render(ui, { wrapper: Wrapper, ...options });
}
