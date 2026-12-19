import { Check } from "lucide-react";

import { pluralize } from "@/shared/lib/format";
import { StatusChip } from "@/shared/ui";

type GroupSummaryCardProps = {
  name: string;
  description: string | null;
  isActive: boolean;
  membersCount: number;
  rolesCount: number;
  campaignYear: number;
};

/** Левая карточка A5 «Контрольная группа» 440 × 300: статус, описание и сводка. */
export function GroupSummaryCard({
  name,
  description,
  isActive,
  membersCount,
  rolesCount,
  campaignYear,
}: GroupSummaryCardProps) {
  const archived = !isActive;
  const membersLabel = pluralize(membersCount, ["участник", "участника", "участников"]);
  const rolesLabel = pluralize(rolesCount, ["роль", "роли", "ролей"]);

  return (
    <section className="flex h-[300px] shrink-0 flex-col rounded-card border border-line bg-surface px-5 pt-5 pb-5">
      <p className="text-[9.5px] leading-[11px] font-bold tracking-[0.08em] text-faint uppercase">
        Контрольная группа
      </p>
      <h2 className="mt-2 truncate text-[22px] leading-[27px] font-bold text-ink">{name}</h2>

      <div className="mt-2.5">
        <StatusChip tone={archived ? "muted" : "dark"} className="min-w-[76px]">
          {archived ? "Архив" : "Активна"}
        </StatusChip>
      </div>

      <p
        className={
          description
            ? "mt-3 truncate text-[12px] leading-[17px] text-ink-soft"
            : "mt-3 text-[11.5px] leading-[14px] text-faint"
        }
        title={description ?? undefined}
      >
        {description ?? "Описание не задано"}
      </p>

      <div className="mt-4 grid grid-cols-3">
        <div>
          <p className="text-[24px] leading-[29px] font-bold text-ink">{membersCount}</p>
          <p className="mt-1 text-[10px] leading-[12px] text-muted">{membersLabel}</p>
        </div>
        <div>
          <p className="text-[24px] leading-[29px] font-bold text-ink">{rolesCount}</p>
          <p className="mt-1 text-[10px] leading-[12px] text-muted">{rolesLabel}</p>
        </div>
        <div>
          <p className="text-[24px] leading-[29px] font-bold text-accent">{campaignYear}</p>
          <p className="mt-1 text-[10px] leading-[12px] text-muted">кампания</p>
        </div>
      </div>

      <div className="mt-auto border-t border-line pt-3.5">
        <p className="flex items-center gap-2 text-[11.5px] leading-[14px] font-medium text-ink-soft">
          <Check aria-hidden size={16} strokeWidth={1.8} className="shrink-0 text-ink" />
          {archived
            ? "Группа в архиве — не участвует в кампаниях"
            : `Группа активна в кампании ${campaignYear}`}
        </p>
      </div>
    </section>
  );
}
