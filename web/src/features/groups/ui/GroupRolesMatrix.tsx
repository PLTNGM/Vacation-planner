import { Info } from "lucide-react";

import type { ControlGroupMemberResponse, RoleCoverageSummaryResponse } from "@/shared/api/types";

type GroupRolesMatrixProps = {
  roleSummary: RoleCoverageSummaryResponse[];
  members: ControlGroupMemberResponse[];
};

/** Карточка A5 «Роль → сотрудники»: матрица укомплектованности ролей в контрольной группе. */
export function GroupRolesMatrix({ roleSummary, members }: GroupRolesMatrixProps) {
  return (
    <section className="flex min-h-0 flex-1 flex-col rounded-card border border-line bg-surface px-5 pt-5 pb-4">
      <h2 className="text-[14px] leading-[17px] font-bold text-ink">Роль → сотрудники</h2>
      <p className="mt-1 text-[10.5px] leading-[13px] text-faint">Матрица состава группы</p>

      <div className="mt-2 min-h-0 flex-1 overflow-y-auto">
        {roleSummary.map(({ role, active_employees_count }) => {
          const people = members.filter((member) =>
            member.roles.some((assignedRole) => assignedRole.id === role.id),
          );

          return (
            <div key={role.id} className="mt-5 first:mt-2">
              <div className="flex items-center">
                <span
                  aria-hidden
                  className="h-2 w-2 shrink-0 rounded-pill border border-line-soft"
                  style={{ backgroundColor: role.color }}
                />
                <span className="ml-2 text-[12px] leading-[15px] font-semibold text-ink">
                  {role.name}
                </span>
                <span className="ml-auto text-[11.5px] leading-[15px] font-semibold text-muted">
                  {active_employees_count}
                </span>
              </div>

              <div className="mt-2 grid grid-cols-2 gap-x-2.5 gap-y-1">
                {people.map((person) => (
                  <span
                    key={person.employee_id}
                    title={person.full_name}
                    className="flex h-7 truncate rounded-chip bg-surface-soft px-2.5 text-[10.5px] leading-[14px] font-medium text-ink-soft"
                  >
                    <span className="my-auto truncate">{person.full_name}</span>
                  </span>
                ))}
              </div>
            </div>
          );
        })}

        {roleSummary.length === 0 ? (
          <p className="mt-4 text-[11.5px] leading-[14px] text-faint">
            В группе пока нет участников — добавьте первого сотрудника и его роли.
          </p>
        ) : null}
      </div>

      <p className="mt-3 flex items-start gap-2 text-[10px] leading-[14px] text-muted">
        <Info aria-hidden size={15} strokeWidth={1.5} className="mt-px shrink-0 text-muted" />
        Сотрудник может входить в несколько контрольных групп
      </p>
    </section>
  );
}
