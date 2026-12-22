import type { EmployeeVacationStatus, VacationRequestStatus } from "@/shared/api/types";
import type { StatusTone } from "@/shared/ui";

export const EMPLOYEE_STATUS_META: Record<
  EmployeeVacationStatus,
  { label: string; tone: StatusTone }
> = {
  draft: { label: "Черновик", tone: "outline" },
  pending: { label: "На проверке", tone: "accent" },
  revision: { label: "На доработке", tone: "accentSoft" },
  approved: { label: "Согласована", tone: "dark" },
  rejected: { label: "Отклонена", tone: "muted" },
  cancelled: { label: "Отозвана", tone: "outline" },
  withdrawn: { label: "Отозвана", tone: "outline" },
};

export function mapBackendStatus(status: VacationRequestStatus): EmployeeVacationStatus {
  switch (status) {
    case "approved":
      return "approved";
    case "rejected":
      return "rejected";
    case "cancelled":
      return "cancelled";
    default:
      return "pending";
  }
}

export function isEditableEmployeeStatus(status: EmployeeVacationStatus): boolean {
  return status === "draft" || status === "revision";
}

export function isWithdrawableEmployeeStatus(status: EmployeeVacationStatus): boolean {
  return status === "pending";
}
