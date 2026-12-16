import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import type { RadioOption } from "@/shared/ui";

export type Membership = {
  groupId: string;
  roleId: string;
};

export type SystemRole = "employee" | "manager" | "admin";

export const systemRoleOptions: RadioOption[] = [
  { value: "employee", label: "Сотрудник", description: "Вносит пожелания и следит за статусом" },
  { value: "manager", label: "Руководитель", description: "Согласует заявки своей группы" },
  { value: "admin", label: "Администратор", description: "Полный доступ к настройкам" },
];

/** Дни отпуска приходят из полей строкой: допускаем запятую как десятичный разделитель. */
export function parseDays(value: string): number {
  const parsed = Number(value.replace(",", ".").trim());
  return Number.isFinite(parsed) ? parsed : 0;
}

function daysField(emptyMessage: string, min: number, max: number) {
  return z
    .string()
    .trim()
    .min(1, emptyMessage)
    .refine((value) => Number.isFinite(Number(value.replace(",", "."))), "Введите число")
    .refine((value) => {
      const parsed = parseDays(value);
      return parsed >= min && parsed <= max;
    }, `Допустимо от ${min} до ${max}`);
}

export const employeeSchema = z.object({
  fullName: z.string().trim().min(1, "Укажите ФИО"),
  personnelNumber: z.string().trim().min(1, "Укажите табельный номер"),
  departmentId: z.string().min(1, "Выберите подразделение"),
  position: z.string().trim(),
  managerId: z.string(),
  email: z.string().trim().min(1, "Укажите рабочий e-mail").email("Неверный формат e-mail"),
  hireDate: z.string().trim(),
  mainDays: daysField("Укажите норму основного отпуска", 1, 99),
  extraDays: z.string().min(1, "Выберите норму"),
  nrdDays: daysField("Укажите норму за НРД", 0, 99),
  pastDays: daysField("Укажите остаток прошлых лет", 0, 99),
});

export type EmployeeFormValues = z.infer<typeof employeeSchema>;

export type VacationBalance = {
  main: number;
  extra: number;
  nrd: number;
  past: number;
  total: number;
};

/** Черновик пуст: администратор заполняет карточку с нуля (A2, шаг 3). */
const employeeDraft: EmployeeFormValues = {
  fullName: "",
  personnelNumber: "",
  departmentId: "",
  position: "",
  managerId: "",
  email: "",
  hireDate: "",
  mainDays: "",
  extraDays: "",
  nrdDays: "",
  pastDays: "",
};

/**
 * Состояние карточки сотрудника (A2): поля формы, участия в контрольных группах,
 * учётная запись и системная роль. Расчёт остатка — единственный источник для правой колонки.
 */
export function useEmployeeForm() {
  const form = useForm<EmployeeFormValues>({
    resolver: zodResolver(employeeSchema),
    defaultValues: employeeDraft,
  });

  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [membershipDraft, setMembershipDraft] = useState<Membership>({
    groupId: "",
    roleId: "",
  });
  const [accountEnabled, setAccountEnabled] = useState(false);
  const [systemRole, setSystemRole] = useState<SystemRole | "">("");

  const mainDays = useWatch({ control: form.control, name: "mainDays" });
  const extraDays = useWatch({ control: form.control, name: "extraDays" });
  const nrdDays = useWatch({ control: form.control, name: "nrdDays" });
  const pastDays = useWatch({ control: form.control, name: "pastDays" });

  const balance: VacationBalance = {
    main: parseDays(mainDays ?? ""),
    extra: parseDays(extraDays ?? ""),
    nrd: parseDays(nrdDays ?? ""),
    past: parseDays(pastDays ?? ""),
    total:
      parseDays(mainDays ?? "") +
      parseDays(extraDays ?? "") +
      parseDays(nrdDays ?? "") +
      parseDays(pastDays ?? ""),
  };
  const hasMembership = (membership: Membership) =>
    memberships.some(
      (item) => item.groupId === membership.groupId && item.roleId === membership.roleId,
    );

  const addMembership = () => {
    if (!membershipDraft.groupId || !membershipDraft.roleId) return;
    setMemberships((current) =>
      hasMembershipIn(current, membershipDraft) ? current : [...current, membershipDraft],
    );
  };

  const removeMembership = (membership: Membership) => {
    setMemberships((current) => current.filter((item) => !sameMembership(item, membership)));
  };

  return {
    form,
    balance,
    memberships,
    membershipDraft,
    setMembershipDraft,
    addMembership,
    removeMembership,
    canAddMembership:
      membershipDraft.groupId !== "" &&
      membershipDraft.roleId !== "" &&
      !hasMembership(membershipDraft),
    accountEnabled,
    setAccountEnabled,
    systemRole,
    setSystemRole,
  };
}

export type EmployeeFormController = ReturnType<typeof useEmployeeForm>;

function sameMembership(left: Membership, right: Membership): boolean {
  return left.groupId === right.groupId && left.roleId === right.roleId;
}

function hasMembershipIn(list: Membership[], membership: Membership): boolean {
  return list.some((item) => sameMembership(item, membership));
}
