import type { ReactNode } from "react";

import { AuthProvider } from "./AuthProvider";
import { QueryProvider } from "./QueryProvider";
import { ToastProvider } from "./ToastProvider";
import { YearProvider } from "./YearProvider";

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <QueryProvider>
        <YearProvider>
          <ToastProvider>{children}</ToastProvider>
        </YearProvider>
      </QueryProvider>
    </AuthProvider>
  );
}
