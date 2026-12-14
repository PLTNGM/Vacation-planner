import type { ComponentType } from "react";

import {
  BarChart3,
  CalendarDays,
  FolderOpen,
  LayoutGrid,
  Megaphone,
  ShieldCheck,
  Users,
  UsersRound,
} from "lucide-react";

import type { Role } from "@/shared/config/permissions";

export type NavIcon = ComponentType<{
  className?: string;
  size?: number | string;
  strokeWidth?: number | string;
}>;

export type NavItem = {
  to: string;
  label: string;
  icon: NavIcon;
  role: Role;
  end?: boolean;
};

/** Пункты админского сайдбара — порядок и подписи из макета A5/A9. */
export const adminNavigation: NavItem[] = [
  { to: "/admin", label: "Обзор", icon: LayoutGrid, role: "admin", end: true },
  { to: "/admin/campaigns", label: "Кампании", icon: Megaphone, role: "admin" },
  { to: "/admin/employees", label: "Сотрудники", icon: Users, role: "admin" },
  { to: "/admin/groups", label: "Контрольные группы", icon: UsersRound, role: "admin" },
  { to: "/admin/calendar", label: "Производственный календарь", icon: CalendarDays, role: "admin" },
  { to: "/admin/dictionaries", label: "Справочники", icon: FolderOpen, role: "admin" },
  { to: "/admin/reports", label: "Отчёты", icon: BarChart3, role: "admin" },
  { to: "/admin/access", label: "Пользователи и доступы", icon: ShieldCheck, role: "admin" },
];
