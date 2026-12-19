import { CalendarDays } from "lucide-react";

import { maskDateInput } from "@/shared/lib/date-mask";
import { Input } from "@/shared/ui";

type CampaignDateInputProps = {
  label: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
};

/** Поле даты кампании (A8): маска ДД.ММ.ГГГГ и иконка календаря. */
export function CampaignDateInput({ label, value, error, onChange }: CampaignDateInputProps) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[11.5px] leading-[14px] font-semibold text-muted">{label}</span>
      <Input
        inputMode="numeric"
        maxLength={10}
        placeholder="ДД.ММ.ГГГГ"
        value={value}
        error={error}
        icon={<CalendarDays aria-hidden size={16} strokeWidth={1.5} />}
        className="h-11 w-[220px] text-[13px]"
        onChange={(event) => onChange(maskDateInput(event.target.value, value))}
      />
    </label>
  );
}
