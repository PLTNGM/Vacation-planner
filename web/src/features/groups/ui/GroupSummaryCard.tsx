import { Check } from "lucide-react";

import type { DictionaryStatus } from "@/mocks/dictionaries";
import { StatusChip } from "@/shared/ui";

type GroupSummaryCardProps = {
  name: string;
  status: DictionaryStatus;
  managerName: string | null;
  managerInitials: string | null;
  membersCount: number;
  rolesCount: number;
  campaignYear: number;
  inCampaign: boolean;
};

/** Левая карточка A5 «Контрольная группа» 440 × 300: статус, руководитель и сводка. */
export function GroupSummaryCard({
  name,
  status,
  managerName,
  managerInitials,
  membersCount,
  rolesCount,
  campaignYear,
  inCampaign,
}: GroupSummaryCardProps) {
  const archived = status === "archived";
  const activeInCampaign = inCampaign && !archived;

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

      <div className="mt-4 flex items-center gap-2.5">
        {managerName ? (
          <>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-pill bg-avatar-1 text-[10.5px] leading-[13px] font-semibold text-accent-ink">
              {managerInitials}
            </span>
            <div className="min-w-0">
              <p className="truncate text-[12.5px] leading-[15px] font-semibold text-ink">
                {managerName}
              </p>
              <p className="mt-0.5 text-[10px] leading-[12px] text-faint">
                Ответственный руководитель
              </p>
            </div>
          </>
        ) : (
          <p className="text-[11.5px] leading-[14px] text-faint">Руководитель не назначен</p>
        )}
      </div>

      <div className="mt-4 grid grid-cols-3">
        <div>
          <p className="text-[24px] leading-[29px] font-bold text-ink">{membersCount}</p>
          <p className="mt-1 text-[10px] leading-[12px] text-muted">участников</p>
        </div>
        <div>
          <p className="text-[24px] leading-[29px] font-bold text-ink">{rolesCount}</p>
          <p className="mt-1 text-[10px] leading-[12px] text-muted">роли</p>
        </div>
        <div>
          <p className="text-[24px] leading-[29px] font-bold text-accent">{campaignYear}</p>
          <p className="mt-1 text-[10px] leading-[12px] text-muted">кампания</p>
        </div>
      </div>

      <div className="mt-auto border-t border-line pt-3.5">
        <p className="flex items-center gap-2 text-[11.5px] leading-[14px] font-medium text-ink-soft">
          <Check aria-hidden size={16} strokeWidth={1.8} className="shrink-0 text-ink" />
          {activeInCampaign
            ? `Группа участвует в кампании ${campaignYear}`
            : archived
              ? "Группа в архиве — не участвует в кампаниях"
              : `Группа не участвует в кампании ${campaignYear}`}
        </p>
      </div>
    </section>
  );
}
