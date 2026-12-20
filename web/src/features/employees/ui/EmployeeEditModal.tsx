import { useId, useState } from "react";

import { useToast } from "@/app/providers/useToast";
import { useUpdateEmployeeMutation } from "@/entities/employee";
import { applyFormApiError, pickFieldErrors } from "@/shared/api/errors";
import type { EmployeeResponse } from "@/shared/api/types";
import { Button, Input, Modal } from "@/shared/ui";

type EditFormState = {
  last_name: string;
  first_name: string;
  middle_name: string;
  email: string;
  tab_number: string;
  department: string;
  position: string;
  annual_vacation_days: string;
};

type EditFieldErrors = Partial<Record<keyof EditFormState, string>>;

const EDIT_FIELD_KEYS: ReadonlyArray<keyof EditFormState> = [
  "last_name",
  "first_name",
  "middle_name",
  "email",
  "tab_number",
  "department",
  "position",
  "annual_vacation_days",
];

function toEditFormState(employee: EmployeeResponse): EditFormState {
  return {
    last_name: employee.last_name,
    first_name: employee.first_name,
    middle_name: employee.middle_name ?? "",
    email: employee.email,
    tab_number: employee.tab_number ?? "",
    department: employee.department ?? "",
    position: employee.position ?? "",
    annual_vacation_days: String(employee.annual_vacation_days),
  };
}

export type EmployeeEditModalProps = {
  employee: EmployeeResponse;
  departments: string[];
  positions: string[];
  onClose: () => void;
};

/** Модалка редактирования основных данных и годовой нормы отпуска сотрудника (`PATCH /employees/{id}`). */
export function EmployeeEditModal({
  employee,
  departments,
  positions,
  onClose,
}: EmployeeEditModalProps) {
  const { notify } = useToast();
  const departmentsListId = useId();
  const positionsListId = useId();
  const updateEmployeeMutation = useUpdateEmployeeMutation();

  const [values, setValues] = useState<EditFormState>(() => toEditFormState(employee));
  const [fieldErrors, setFieldErrors] = useState<EditFieldErrors>({});
  const [formError, setFormError] = useState<string>();

  const updateField = (field: keyof EditFormState, value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    setFormError(undefined);
  };

  const submit = async () => {
    const nextErrors: EditFieldErrors = {};
    const lastName = values.last_name.trim();
    const firstName = values.first_name.trim();
    const middleName = values.middle_name.trim();
    const email = values.email.trim();
    const tabNumber = values.tab_number.trim();
    const department = values.department.trim();
    const position = values.position.trim();
    const rawDays = values.annual_vacation_days.trim();
    const annualDays = Number(rawDays);

    if (!lastName) {
      nextErrors.last_name = "Укажите фамилию";
    }
    if (!firstName) {
      nextErrors.first_name = "Укажите имя";
    }
    if (!email) {
      nextErrors.email = "Укажите рабочий e-mail";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      nextErrors.email = "Неверный формат e-mail";
    }
    if (
      rawDays === "" ||
      !Number.isInteger(annualDays) ||
      annualDays < 0 ||
      annualDays > 366
    ) {
      nextErrors.annual_vacation_days = "Укажите целое число от 0 до 366";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setFormError(undefined);

    try {
      const updated = await updateEmployeeMutation.mutateAsync({
        employeeId: employee.id,
        payload: {
          last_name: lastName,
          first_name: firstName,
          middle_name: middleName || null,
          email,
          tab_number: tabNumber || null,
          department: department || null,
          position: position || null,
          annual_vacation_days: annualDays,
        },
      });
      notify({
        title: "Данные сотрудника обновлены",
        description: updated.full_name,
        tone: "success",
      });
      onClose();
    } catch (error) {
      applyFormApiError(error, {
        fallbackMessage: "Не удалось сохранить изменения",
        onFieldErrors: (serverFields) => {
          const { mapped, hasAny } = pickFieldErrors(serverFields, EDIT_FIELD_KEYS);
          setFieldErrors(mapped);
          return hasAny;
        },
        onFormError: setFormError,
      });
    }
  };

  const isSaving = updateEmployeeMutation.isPending;

  return (
    <Modal
      open
      title="Редактирование сотрудника"
      description={employee.full_name}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSaving}>
            Отмена
          </Button>
          <Button
            onClick={() => {
              void submit();
            }}
            disabled={isSaving}
          >
            {isSaving ? "Сохранение..." : "Сохранить"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3.5 pb-2">
        {formError ? (
          <p
            role="alert"
            className="rounded-control border border-danger/30 bg-danger/5 px-3 py-2 text-caption text-danger"
          >
            {formError}
          </p>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Фамилия"
            required
            value={values.last_name}
            error={fieldErrors.last_name}
            onChange={(event) => updateField("last_name", event.target.value)}
          />
          <Input
            label="Имя"
            required
            value={values.first_name}
            error={fieldErrors.first_name}
            onChange={(event) => updateField("first_name", event.target.value)}
          />
        </div>

        <Input
          label="Отчество"
          value={values.middle_name}
          error={fieldErrors.middle_name}
          onChange={(event) => updateField("middle_name", event.target.value)}
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Рабочий e-mail"
            required
            type="email"
            value={values.email}
            error={fieldErrors.email}
            onChange={(event) => updateField("email", event.target.value)}
          />
          <Input
            label="Табельный номер"
            value={values.tab_number}
            error={fieldErrors.tab_number}
            onChange={(event) => updateField("tab_number", event.target.value)}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Подразделение"
            list={departmentsListId}
            value={values.department}
            error={fieldErrors.department}
            onChange={(event) => updateField("department", event.target.value)}
          />
          <Input
            label="Должность"
            list={positionsListId}
            value={values.position}
            error={fieldErrors.position}
            onChange={(event) => updateField("position", event.target.value)}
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

        <Input
          label="Ежегодный отпуск, дней"
          required
          inputMode="numeric"
          value={values.annual_vacation_days}
          error={fieldErrors.annual_vacation_days}
          onChange={(event) => updateField("annual_vacation_days", event.target.value)}
        />
      </div>
    </Modal>
  );
}
