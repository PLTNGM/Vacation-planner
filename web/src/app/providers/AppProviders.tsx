import type { ReactNode } from "react";

import { AuthProvider } from "./AuthProvider";
import { QueryProvider } from "./QueryProvider";
import { ToastProvider } from "./ToastProvider";
import { YearProvider } from "./YearProvider";

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <QueryProvider>
      <AuthProvider>
        <YearProvider>
          <ToastProvider>{children}</ToastProvider>
        </YearProvider>
      </AuthProvider>
    </QueryProvider>
  );
}
