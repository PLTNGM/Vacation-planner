import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import {
  EMPTY_SCOPE,
  effectiveScopeForRole,
  scopeFromAccount,
  type ResponsibilityScope,
} from "@/features/access-manage";
import type { AccountResponse, EmployeeDetailResponse } from "@/shared/api/types";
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

export const employeeSchema = z.object({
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
  annual_vacation_days: nonNegativeIntField("Укажите годовую норму отпуска", 366),
  pastDays: z
    .string()
    .trim()
    .min(1, "Укажите остаток прошлых лет")
    .refine((value) => /^-?\d+$/.test(value), "Введите целое число")
    .refine((value) => {
      const parsed = Number(value);
      return parsed >= -366 && parsed <= 366;
    }, "Допустимо от -366 до 366"),
});

export type EmployeeFormValues = z.infer<typeof employeeSchema>;

export type EmployeeBalancePreview = {
  annual: number;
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
  annual_vacation_days: "28",
  pastDays: "0",
};

function formValuesFromEmployee(employee: EmployeeDetailResponse): EmployeeFormValues {
  return {
    last_name: employee.last_name,
    first_name: employee.first_name,
    middle_name: employee.middle_name ?? "",
    tab_number: employee.tab_number ?? "",
    department: employee.department ?? "",
    position: employee.position ?? "",
    email: employee.email,
    annual_vacation_days: String(employee.annual_vacation_days),
    pastDays: "0",
  };
}

function membershipsFromEmployee(employee: EmployeeDetailResponse | undefined): Membership[] {
  if (!employee) return [];
  const result: Membership[] = [];
  for (const assignment of employee.control_groups) {
    for (const role of assignment.roles) {
      const membership = {
        groupId: String(assignment.control_group_id),
        roleId: String(role.id),
      };
      if (!hasMembershipIn(result, membership)) {
        result.push(membership);
      }
    }
  }
  return result;
}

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

export type UseEmployeeFormOptions = {
  /** Детальная карточка сотрудника для режима редактирования. */
  employee?: EmployeeDetailResponse;
  /** Существующая учётная запись сотрудника (если уже создана). */
  account?: AccountResponse | null;
};

/**
 * Состояние карточки сотрудника (A2): единая форма для создания и редактирования —
 * поля профиля, годовая норма отпуска, участия в контрольных группах и учётная запись.
 */
export function useEmployeeForm(options: UseEmployeeFormOptions = {}) {
  const initialEmployee = options.employee;
  const existingAccount = options.account ?? null;
  const initialMemberships = membershipsFromEmployee(initialEmployee);
  const initialAccountScope = existingAccount ? scopeFromAccount(existingAccount) : EMPTY_SCOPE;

  const form = useForm<EmployeeFormValues>({
    resolver: zodResolver(employeeSchema),
    defaultValues: initialEmployee ? formValuesFromEmployee(initialEmployee) : employeeDraft,
  });

  const [memberships, setMemberships] = useState<Membership[]>(initialMemberships);
  const [initialMembershipsState] = useState<Membership[]>(initialMemberships);
  const [membershipDraft, setMembershipDraft] = useState<Membership>({
    groupId: "",
    roleId: "",
  });
  const [accountEnabled, setAccountEnabledState] = useState(false);
  const [systemRole, setSystemRoleState] = useState<SystemRole | "">(
    existingAccount?.system_role ?? "",
  );
  const [scope, setScopeState] = useState<ResponsibilityScope>(initialAccountScope);
  const [accountError, setAccountError] = useState<string>();

  const annualVacationDays = useWatch({ control: form.control, name: "annual_vacation_days" });
  const pastDays = useWatch({ control: form.control, name: "pastDays" });

  const annual = parseDays(annualVacationDays ?? "");
  const past = parseDays(pastDays ?? "");

  const balance: EmployeeBalancePreview = {
    annual,
    past,
    total: annual + past,
  };

  const effectiveScope: ResponsibilityScope = systemRole
    ? effectiveScopeForRole(systemRole, scope)
    : EMPTY_SCOPE;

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

  const setScope = (nextScope: ResponsibilityScope) => {
    setScopeState(nextScope);
  };

  return {
    form,
    balance,
    memberships,
    initialMemberships: initialMembershipsState,
    membershipDraft,
    setMembershipDraft,
    addMembership,
    removeMembership,
    canAddMembership:
      membershipDraft.groupId !== "" &&
      membershipDraft.roleId !== "" &&
      !hasMembership(membershipDraft),
    account: existingAccount,
    hasAccount: existingAccount !== null,
    accountEnabled,
    setAccountEnabled,
    systemRole,
    setSystemRole,
    scope,
    setScope,
    effectiveScope,
    initialScope: initialAccountScope,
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
