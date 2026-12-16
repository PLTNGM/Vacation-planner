import { CalendarDays, Mail } from "lucide-react";
import type { FormEvent } from "react";

import { MembershipEditor } from "./MembershipEditor";

import { maskDateInput } from "@/shared/lib/date-mask";
import { maskDaysInput } from "../model/number-mask";
import type { EmployeeFormController } from "../model/useEmployeeForm";
import {
  mockDepartments,
  mockExtraDaysOptions,
  mockManagers,
  type DictionaryOption,
} from "@/mocks/dictionaries";
import { Input, Select } from "@/shared/ui";

type EmployeeFormProps = {
  employee: EmployeeFormController;
  groups: DictionaryOption[];
  roles: DictionaryOption[];
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

/** Плотные поля A2: подпись 11,5 px вместо стандартных 13, чтобы карточка влезала без скролла. */
const LABEL = "text-[11.5px] leading-[14px]";

/**
 * Карточка сотрудника (A2, левая колонка 1010 px): основные данные,
 * нормы отпуска и участие в контрольных группах. Кнопки сохранения живут
 * справа внизу и связаны с формой атрибутом `form`.
 */
export function EmployeeForm({ employee, groups, roles, onSubmit }: EmployeeFormProps) {
  const {
    register,
    setValue,
    getValues,
    formState: { errors },
  } = employee.form;

  return (
    <form
      id="employee-form"
      noValidate
      onSubmit={onSubmit}
      className="flex min-h-0 flex-col overflow-hidden rounded-card border border-line bg-surface"
    >
      <div className="scrollbar-subtle flex min-h-0 flex-1 flex-col justify-between overflow-y-auto px-5 pt-4 pb-4">
        <section className="shrink-0">
          <h2 className="text-[16px] leading-5 font-bold text-ink">Основные данные</h2>

          <div className="mt-2.5 flex flex-col gap-2.5">
            <Input
              label="ФИО"
              labelClassName={LABEL}
              required
              autoComplete="name"
              placeholder="Фамилия Имя Отчество"
              error={errors.fullName?.message}
              {...register("fullName")}
            />

            <div className="grid gap-x-6 gap-y-2.5 md:grid-cols-2">
              <Input
                label="Табельный номер"
                labelClassName={LABEL}
                required
                inputMode="numeric"
                placeholder="000000"
                error={errors.personnelNumber?.message}
                {...register("personnelNumber")}
              />

              <Select
                label="Подразделение"
                labelClassName={LABEL}
                required
                error={errors.departmentId?.message}
                {...register("departmentId")}
              >
                <option value="">Выберите подразделение</option>
                {mockDepartments.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </Select>

              <Input
                label="Должность"
                labelClassName={LABEL}
                placeholder="Например, ведущий аналитик"
                error={errors.position?.message}
                {...register("position")}
              />

              <Select label="Руководитель" labelClassName={LABEL} {...register("managerId")}>
                <option value="">Не назначен</option>
                {mockManagers.map((manager) => (
                  <option key={manager.id} value={manager.id}>
                    {manager.name}
                  </option>
                ))}
              </Select>

              <Input
                label="Рабочий e-mail"
                labelClassName={LABEL}
                required
                type="email"
                autoComplete="email"
                placeholder="name@company.ru"
                icon={<Mail aria-hidden size={14} strokeWidth={1.5} />}
                error={errors.email?.message}
                {...register("email")}
              />

              <Input
                label="Дата приёма"
                labelClassName={LABEL}
                inputMode="numeric"
                maxLength={10}
                placeholder="ДД.ММ.ГГГГ"
                icon={<CalendarDays aria-hidden size={14} strokeWidth={1.5} />}
                error={errors.hireDate?.message}
                {...register("hireDate")}
                onChange={(event) => {
                  const next = maskDateInput(
                    event.target.value,
                    getValues("hireDate") ?? "",
                  );
                  event.target.value = next;
                  setValue("hireDate", next, { shouldDirty: true });
                }}
              />
            </div>
          </div>
        </section>

        <div className="my-3 h-px shrink-0 bg-line" />

        <section className="shrink-0">
          <h2 className="text-[16px] leading-5 font-bold text-ink">Нормы отпуска</h2>

          <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
            <Input
              label="Основной, дней"
              labelClassName={LABEL}
              inputMode="numeric"
              maxLength={2}
              placeholder="28"
              error={errors.mainDays?.message}
              {...register("mainDays")}
              onChange={(event) => {
                const next = maskDaysInput(event.target.value, { maxIntegerDigits: 2 });
                event.target.value = next;
                setValue("mainDays", next, { shouldDirty: true });
              }}
            />

            <Select
              label="Дополнительный, дней"
              labelClassName={LABEL}
              error={errors.extraDays?.message}
              {...register("extraDays")}
            >
              <option value="">Не выбрано</option>
              {mockExtraDaysOptions.map((days) => (
                <option key={days} value={days}>
                  {days}
                </option>
              ))}
            </Select>

            <Input
              label="За НРД, дней"
              labelClassName={LABEL}
              inputMode="numeric"
              maxLength={2}
              placeholder="0"
              error={errors.nrdDays?.message}
              {...register("nrdDays")}
              onChange={(event) => {
                const next = maskDaysInput(event.target.value, { maxIntegerDigits: 2 });
                event.target.value = next;
                setValue("nrdDays", next, { shouldDirty: true });
              }}
            />

            <Input
              label="Остаток прошлых лет"
              labelClassName={LABEL}
              inputMode="decimal"
              maxLength={4}
              placeholder="0"
              error={errors.pastDays?.message}
              {...register("pastDays")}
              onChange={(event) => {
                const next = maskDaysInput(event.target.value, {
                  maxIntegerDigits: 2,
                  allowFraction: true,
                });
                event.target.value = next;
                setValue("pastDays", next, { shouldDirty: true });
              }}
            />
          </div>
        </section>

        <div className="mt-5 mb-4 h-px shrink-0 bg-line" />

        <MembershipEditor
          groups={groups}
          roles={roles}
          memberships={employee.memberships}
          draft={employee.membershipDraft}
          canAdd={employee.canAddMembership}
          onDraftChange={employee.setMembershipDraft}
          onAdd={employee.addMembership}
          onRemove={employee.removeMembership}
        />
      </div>

      <p className="shrink-0 px-5 pt-2 pb-4 text-[10.5px] leading-[13px] text-muted">
        Поля со звёздочкой обязательны. Табельный номер и e-mail должны быть уникальными.
      </p>
    </form>
  );
}
