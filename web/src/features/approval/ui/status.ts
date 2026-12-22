import type { StatusTone } from "@/shared/ui";

import type { ApprovalDisplayStatus } from "../model/approval";

export const APPROVAL_STATUS_META: Record<
  ApprovalDisplayStatus,
  { label: string; tone: StatusTone }
> = {
  pending: { label: "На проверке", tone: "accent" },
  approved: { label: "Согласована", tone: "dark" },
  rejected: { label: "Отклонена", tone: "muted" },
  cancelled: { label: "Отозвана", tone: "outline" },
  revision: { label: "На доработке", tone: "accentSoft" },
};

export const APPROVAL_STATUS_FILTER_OPTIONS: {
  value: ApprovalDisplayStatus;
  label: string;
}[] = [
  { value: "pending", label: "На проверке" },
  { value: "approved", label: "Согласована" },
  { value: "revision", label: "На доработке" },
  { value: "rejected", label: "Отклонена" },
  { value: "cancelled", label: "Отозвана" },
];
