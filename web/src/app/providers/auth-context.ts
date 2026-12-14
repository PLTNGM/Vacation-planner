import { createContext } from "react";

import type { Role } from "@/shared/config/permissions";

export type AuthUser = {
  id: string;
  name: string;
  role: Role;
};

export type AuthContextValue = {
  user: AuthUser | null;
  signIn: (user: AuthUser) => void;
  signOut: () => void;
};

export const AuthContext = createContext<AuthContextValue | null>(null);

export const AUTH_STORAGE_KEY = "vacation-planner.auth.user";
