import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import type { SystemRole } from "@/shared/config/permissions";
import type { RadioOption } from "@/shared/ui";

export type { SystemRole };

export type SelectOption = {
  id: string;
  name: string;
};

export type Membership = {
  groupId: string;
  roleId: string;
};

export const EXTRA_DAYS_OPTIONS = ["0", "8", "16", "24"] as const;

export const systemRoleOptions: RadioOption[] = [
  { value: "employee", label: "Сотрудник", description: "Вносит пожелания и следит за статусом" },
  { value: "manager", label: "Руководитель", description: "Согласует заявки своей группы" },
  { value: "admin", label: "Администратор", description: "Полный доступ к настройкам" },
];

/** Целое число дней из строкового поля формы. */
export function parseDays(value: string): number {
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) return 0;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : 0;
}

function nonNegativeIntField(emptyMessage: string, max: number) {
  return z
    .string()
    .trim()
    .min(1, emptyMessage)
    .refine((value) => /^\d+$/.test(value), "Введите целое число")
    .refine((value) => {
      const parsed = Number(value);
      return parsed >= 0 && parsed <= max;
    }, `Допустимо от 0 до ${max}`);
}

export const employeeSchema = z
  .object({
    last_name: z.string().trim().min(1, "Укажите фамилию").max(100, "Не более 100 символов"),
    first_name: z.string().trim().min(1, "Укажите имя").max(100, "Не более 100 символов"),
    middle_name: z.string().trim().max(100, "Не более 100 символов"),
    tab_number: z.string().trim().max(50, "Не более 50 символов"),
    department: z.string().trim().max(150, "Не более 150 символов"),
    position: z.string().trim().max(150, "Не более 150 символов"),
    email: z
      .string()
      .trim()
      .min(1, "Укажите рабочий e-mail")
      .max(255, "Не более 255 символов")
      .email("Неверный формат e-mail"),
    mainDays: nonNegativeIntField("Укажите норму основного отпуска", 366),
    extraDays: nonNegativeIntField("Выберите норму", 366),
    nrdDays: nonNegativeIntField("Укажите норму за НРД", 366),
    pastDays: z
      .string()
      .trim()
      .min(1, "Укажите остаток прошлых лет")
      .refine((value) => /^-?\d+$/.test(value), "Введите целое число")
      .refine((value) => {
        const parsed = Number(value);
        return parsed >= -366 && parsed <= 366;
      }, "Допустимо от -366 до 366"),
  })
  .superRefine((data, ctx) => {
    if (
      /^\d+$/.test(data.mainDays) &&
      /^\d+$/.test(data.extraDays) &&
      /^\d+$/.test(data.nrdDays)
    ) {
      const annual = Number(data.mainDays) + Number(data.extraDays) + Number(data.nrdDays);
      if (annual > 366) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["mainDays"],
          message: "Годовая норма (основной + доп. + НРД) не должна превышать 366 дней",
        });
      }
    }
  });

export type EmployeeFormValues = z.infer<typeof employeeSchema>;

export type VacationBalance = {
  main: number;
  extra: number;
  nrd: number;
  past: number;
  total: number;
};

const employeeDraft: EmployeeFormValues = {
  last_name: "",
  first_name: "",
  middle_name: "",
  tab_number: "",
  department: "",
  position: "",
  email: "",
  mainDays: "28",
  extraDays: "0",
  nrdDays: "0",
  pastDays: "0",
};

/** Группирует выбранные участия в контрольных группах по `groupId` с уникальными `roleIds`. */
export function groupMembershipsByGroup(
  memberships: Membership[],
): Array<{ groupId: number; roleIds: number[] }> {
  const byGroup = new Map<number, number[]>();
  for (const item of memberships) {
    const groupId = Number(item.groupId);
    const roleId = Number(item.roleId);
    if (!Number.isInteger(groupId) || groupId < 1 || !Number.isInteger(roleId) || roleId < 1) {
      continue;
    }
    const existing = byGroup.get(groupId) ?? [];
    if (!existing.includes(roleId)) {
      existing.push(roleId);
      byGroup.set(groupId, existing);
    }
  }
  return Array.from(byGroup.entries()).map(([groupId, roleIds]) => ({ groupId, roleIds }));
}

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
  const [accountEnabled, setAccountEnabledState] = useState(false);
  const [systemRole, setSystemRoleState] = useState<SystemRole | "">("");
  const [accountError, setAccountError] = useState<string>();

  const mainDays = useWatch({ control: form.control, name: "mainDays" });
  const extraDays = useWatch({ control: form.control, name: "extraDays" });
  const nrdDays = useWatch({ control: form.control, name: "nrdDays" });
  const pastDays = useWatch({ control: form.control, name: "pastDays" });

  const main = parseDays(mainDays ?? "");
  const extra = parseDays(extraDays ?? "");
  const nrd = parseDays(nrdDays ?? "");
  const past = parseDays(pastDays ?? "");

  const balance: VacationBalance = {
    main,
    extra,
    nrd,
    past,
    total: main + extra + nrd + past,
  };

  const hasMembership = (membership: Membership) => hasMembershipIn(memberships, membership);

  const addMembership = () => {
    if (!membershipDraft.groupId || !membershipDraft.roleId) return;
    setMemberships((current) =>
      hasMembershipIn(current, membershipDraft) ? current : [...current, membershipDraft],
    );
  };

  const removeMembership = (membership: Membership) => {
    setMemberships((current) => current.filter((item) => !sameMembership(item, membership)));
  };

  const setAccountEnabled = (enabled: boolean) => {
    setAccountEnabledState(enabled);
    if (!enabled) {
      setAccountError(undefined);
    }
  };

  const setSystemRole = (role: SystemRole) => {
    setSystemRoleState(role);
    setAccountError(undefined);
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
    accountError,
    setAccountError,
  };
}

export type EmployeeFormController = ReturnType<typeof useEmployeeForm>;

function sameMembership(left: Membership, right: Membership): boolean {
  return left.groupId === right.groupId && left.roleId === right.roleId;
}

function hasMembershipIn(list: Membership[], membership: Membership): boolean {
  return list.some((item) => sameMembership(item, membership));
}
