import type { StatusTone } from "@/shared/ui";

import type { ApprovalDisplayStatus } from "../model/approval";

export const APPROVAL_STATUS_META: Record<
  ApprovalDisplayStatus,
  { label: string; tone: StatusTone }
> = {
  draft: { label: "Черновик", tone: "outline" },
  pending: { label: "На проверке", tone: "accent" },
  revision: { label: "На доработке", tone: "accentSoft" },
  approved: { label: "Согласована", tone: "dark" },
  rejected: { label: "Отклонена", tone: "muted" },
  withdrawn: { label: "Отозвана", tone: "outline" },
  cancelled: { label: "Отменена", tone: "outline" },
};

export const APPROVAL_STATUS_FILTER_OPTIONS: {
  value: ApprovalDisplayStatus;
  label: string;
}[] = [
  { value: "pending", label: "На проверке" },
  { value: "approved", label: "Согласована" },
  { value: "revision", label: "На доработке" },
  { value: "rejected", label: "Отклонена" },
  { value: "withdrawn", label: "Отозвана" },
  { value: "cancelled", label: "Отменена" },
];
