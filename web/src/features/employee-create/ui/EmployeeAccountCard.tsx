import { systemRoleOptions, type SystemRole } from "../model/useEmployeeForm";

import { RadioGroup, Switch } from "@/shared/ui";

type EmployeeAccountCardProps = {
  enabled: boolean;
  role: SystemRole | "";
  error?: string;
  disabled?: boolean;
  onEnabledChange: (enabled: boolean) => void;
  onRoleChange: (role: SystemRole) => void;
};

/**
 * Правая карточка A2 «Учётная запись»: флаг создания доступа и системная роль.
 * Роль выбирается только при включённой учётной записи — без доступа она не нужна.
 */
export function EmployeeAccountCard({
  enabled,
  role,
  error,
  disabled = false,
  onEnabledChange,
  onRoleChange,
}: EmployeeAccountCardProps) {
  return (
    <section className="flex min-h-0 flex-1 flex-col rounded-card border border-line bg-surface px-5 pt-3.5 pb-3">
      <h2 className="text-[16px] leading-5 font-bold text-ink">Учётная запись</h2>
      <p className="mt-0.5 text-[11.5px] leading-[14px] text-muted">
        Доступ в систему и системная роль
      </p>

      <div className="mt-3 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[13px] leading-4 font-semibold text-ink">Создать учётную запись</p>
          <p className="mt-0.5 text-[10.5px] leading-[13px] text-muted">
            Приглашение уйдёт на e-mail
          </p>
        </div>
        <Switch
          checked={enabled}
          disabled={disabled}
          onCheckedChange={onEnabledChange}
          aria-label="Создать учётную запись"
        />
      </div>

      <div className="mt-3 h-px bg-line" />

      <RadioGroup
        label="Системная роль"
        name="systemRole"
        value={role}
        options={systemRoleOptions}
        disabled={disabled || !enabled}
        onValueChange={(next) => onRoleChange(next as SystemRole)}
        className="mt-3 min-h-0 flex-1"
      />

      {error ? (
        <p role="alert" className="mt-2 text-micro text-danger">
          {error}
        </p>
      ) : null}
    </section>
  );
}
