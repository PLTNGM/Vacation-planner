import { createContext } from "react";

import type { SystemRole } from "@/shared/config/permissions";

export type AuthUser = {
  id: number;
  employeeId: number | null;
  name: string;
  email: string;
  systemRole: SystemRole;
};

export type AuthContextValue = {
  user: AuthUser | null;
  isLoading: boolean;
  signIn: (email: string, password: string, rememberMe: boolean) => Promise<AuthUser>;
  registerByInvite: (
    inviteToken: string,
    password: string,
    rememberMe: boolean,
  ) => Promise<AuthUser>;
  signOut: () => Promise<void>;
};

export const AuthContext = createContext<AuthContextValue | null>(null);
