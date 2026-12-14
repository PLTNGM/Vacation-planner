import type { ComponentType } from "react";

import {
  BookOpen,
  Calendar,
  ChartColumn,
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
  end?: boolean;
};

/**
 * Пункты админского сайдбара — иконки сверены с макетом FigCraft (фрейм A5):
 * LayoutDashboard, Megaphone, Users, Layers, Calendar, BookOpen, ChartColumn, ShieldCheck.
 */
export const adminNavigation: NavItem[] = [
  { to: "/admin", label: "Обзор", icon: LayoutDashboard, role: "admin", end: true },
  { to: "/admin/campaigns", label: "Кампании", icon: Megaphone, role: "admin" },
  { to: "/admin/employees", label: "Сотрудники", icon: Users, role: "admin" },
  { to: "/admin/groups", label: "Контрольные группы", icon: Layers, role: "admin" },
  { to: "/admin/calendar", label: "Производственный календарь", icon: Calendar, role: "admin" },
  { to: "/admin/dictionaries", label: "Справочники", icon: BookOpen, role: "admin" },
  { to: "/admin/reports", label: "Отчёты", icon: ChartColumn, role: "admin" },
  { to: "/admin/access", label: "Пользователи и доступы", icon: ShieldCheck, role: "admin" },
];
