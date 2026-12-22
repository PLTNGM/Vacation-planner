import type { ComponentType } from "react";

import {
  BookOpen,
  Calendar,
  ChartColumn,
  ChartGantt,
  ClipboardCheck,
  ClipboardList,
  History,
  LayoutDashboard,
  Layers,
  Megaphone,
  ShieldCheck,
  Users,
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
  /** Точный список ролей (если задан, иерархия не применяется). */
  roles?: Role[];
  end?: boolean;
};

/**
 * Пункты сайдбара с минимально требуемой системной ролью.
 */
export const adminNavigation: NavItem[] = [
  { to: "/dashboard", label: "Обзор", icon: LayoutDashboard, role: "employee", end: true },
  {
    to: "/my-vacations",
    label: "Мои отпуска",
    icon: ClipboardList,
    role: "employee",
    roles: ["employee"],
  },
  {
    to: "/my-schedule",
    label: "График отпусков",
    icon: ChartGantt,
    role: "employee",
    roles: ["employee"],
  },
  { to: "/admin/approvals", label: "На согласовании", icon: ClipboardCheck, role: "manager" },
  { to: "/admin/graphics", label: "Графики отпусков", icon: ChartGantt, role: "manager" },
  { to: "/admin/dictionaries", label: "Справочники", icon: BookOpen, role: "manager" },
  { to: "/admin/campaigns", label: "Кампании", icon: Megaphone, role: "admin" },
  { to: "/admin/employees", label: "Сотрудники", icon: Users, role: "manager" },
  { to: "/admin/groups", label: "Контрольные группы", icon: Layers, role: "employee" },
  { to: "/admin/calendar", label: "Производственный календарь", icon: Calendar, role: "employee" },
  { to: "/admin/reports", label: "Отчёты", icon: ChartColumn, role: "manager" },
  { to: "/admin/history", label: "История и аудит", icon: History, role: "manager" },
  { to: "/admin/access", label: "Пользователи и доступы", icon: ShieldCheck, role: "admin" },
];
