import { Mail } from "lucide-react";
import { useId, type FormEvent } from "react";

import { MembershipEditor } from "./MembershipEditor";

import { maskDaysInput, maskSignedIntegerInput } from "../model/number-mask";
import { type EmployeeFormController, type SelectOption } from "../model/useEmployeeForm";

import { Input } from "@/shared/ui";

type EmployeeFormProps = {
  employee: EmployeeFormController;
  groups: SelectOption[];
  roles: SelectOption[];
  departments: string[];
  positions: string[];
  mode?: "create" | "edit";
  disabled?: boolean;
  profileDisabled?: boolean;
  pastDaysDisabled?: boolean;
  membershipsDisabled?: boolean;
  membershipNotice?: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

/** Плотные поля A2: подпись 11,5 px вместо стандартных 13, чтобы карточка влезала без скролла. */
const LABEL = "text-[11.5px] leading-[14px]";

/**
 * Карточка сотрудника (A2, левая колонка 1010 px): основные данные,
 * нормы отпуска и участие в контрольных группах. Кнопки сохранения живут
 * справа внизу и связаны с формой атрибутом `form`.
 */
export function EmployeeForm({
  employee,
  groups,
  roles,
  departments,
  positions,
  mode = "create",
  disabled = false,
  profileDisabled = disabled,
  pastDaysDisabled = disabled,
  membershipsDisabled = disabled,
  membershipNotice,
  onSubmit,
}: EmployeeFormProps) {
  const departmentsListId = useId();
  const positionsListId = useId();
  const {
    register,
    setValue,
    formState: { errors },
  } = employee.form;

  return (
    <form
      id="employee-form"
      noValidate
      onSubmit={onSubmit}
      className="flex min-w-0 flex-col rounded-card border border-line bg-surface xl:min-h-0 xl:overflow-hidden"
    >
      <div className="flex flex-col justify-between px-5 pb-4 pt-4 xl:scrollbar-subtle xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
        <section className="shrink-0">
          <h2 className="text-[16px] font-bold leading-5 text-ink">Основные данные</h2>

          <div className="mt-2.5 flex flex-col gap-2.5">
            <div className="grid gap-x-4 gap-y-2.5 md:grid-cols-3">
              <Input
                label="Фамилия"
                labelClassName={LABEL}
                required
                autoComplete="family-name"
                placeholder="Иванов"
                disabled={profileDisabled}
                error={errors.last_name?.message}
                {...register("last_name")}
              />

              <Input
                label="Имя"
                labelClassName={LABEL}
                required
                autoComplete="given-name"
                placeholder="Алексей"
                disabled={profileDisabled}
                error={errors.first_name?.message}
                {...register("first_name")}
              />

              <Input
                label="Отчество"
                labelClassName={LABEL}
                autoComplete="additional-name"
                placeholder="Сергеевич"
                disabled={profileDisabled}
                error={errors.middle_name?.message}
                {...register("middle_name")}
              />
            </div>

            <div className="grid gap-x-6 gap-y-2.5 md:grid-cols-2">
              <Input
                label="Табельный номер"
                labelClassName={LABEL}
                inputMode="numeric"
                placeholder="000000"
                disabled={profileDisabled}
                error={errors.tab_number?.message}
                {...register("tab_number")}
              />

              <Input
                label="Подразделение"
                labelClassName={LABEL}
                list={departmentsListId}
                placeholder="Например, Разработка"
                disabled={profileDisabled}
                error={errors.department?.message}
                {...register("department")}
              />

              <Input
                label="Должность"
                labelClassName={LABEL}
                list={positionsListId}
                placeholder="Например, ведущий аналитик"
                disabled={profileDisabled}
                error={errors.position?.message}
                {...register("position")}
              />

              <Input
                label="Рабочий e-mail"
                labelClassName={LABEL}
                required
                type="email"
                autoComplete="email"
                placeholder="name@company.ru"
                disabled={profileDisabled}
                icon={<Mail aria-hidden size={14} strokeWidth={1.5} />}
                error={errors.email?.message}
                {...register("email")}
              />
            </div>

            <datalist id={departmentsListId}>
              {departments.map((department) => (
                <option key={department} value={department} />
              ))}
            </datalist>

            <datalist id={positionsListId}>
              {positions.map((position) => (
                <option key={position} value={position} />
              ))}
            </datalist>
          </div>
        </section>

        <div className="my-3 h-px shrink-0 bg-line" />

        <section className="shrink-0">
          <h2 className="text-[16px] font-bold leading-5 text-ink">Отпуск</h2>

          <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
            <Input
              label="Годовая норма отпуска"
              labelClassName={LABEL}
              inputMode="numeric"
              maxLength={3}
              placeholder="28"
              disabled={profileDisabled}
              hint={
                mode === "edit"
                  ? "Изменение нормы влияет только на будущие начисления — уже начисленные дни не пересчитываются."
                  : undefined
              }
              error={errors.annual_vacation_days?.message}
              {...register("annual_vacation_days")}
              onChange={(event) => {
                const next = maskDaysInput(event.target.value, { maxIntegerDigits: 3 });
                event.target.value = next;
                setValue("annual_vacation_days", next, { shouldDirty: true });
              }}
            />

            {mode === "create" ? (
              <Input
                label="Остаток прошлых лет"
                labelClassName={LABEL}
                inputMode="numeric"
                maxLength={4}
                placeholder="0"
                disabled={pastDaysDisabled}
                error={errors.pastDays?.message}
                {...register("pastDays")}
                onChange={(event) => {
                  const next = maskSignedIntegerInput(event.target.value, 3);
                  event.target.value = next;
                  setValue("pastDays", next, { shouldDirty: true });
                }}
              />
            ) : null}
          </div>
        </section>

        <div className="mb-4 mt-5 h-px shrink-0 bg-line" />

        <MembershipEditor
          groups={groups}
          roles={roles}
          memberships={employee.memberships}
          draft={employee.membershipDraft}
          canAdd={employee.canAddMembership}
          disabled={membershipsDisabled}
          notice={membershipNotice}
          onDraftChange={employee.setMembershipDraft}
          onAdd={employee.addMembership}
          onRemove={employee.removeMembership}
        />
      </div>

      <p className="shrink-0 px-5 pb-4 pt-2 text-[10.5px] leading-[13px] text-muted">
        Поля со звёздочкой обязательны. Табельный номер и e-mail должны быть уникальными.
      </p>
    </form>
  );
}
