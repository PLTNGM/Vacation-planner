import { useCallback, useMemo, useState } from "react";

import { useToast } from "@/app/providers/useToast";
import { useAllAccountsQuery } from "@/entities/account";
import { useCalendarQuery } from "@/entities/calendar";
import {
  CAMPAIGN_STATUS_META,
  useCampaignPreviewQuery,
  useCreateCampaignMutation,
  useUpdateCampaignMutation,
} from "@/entities/campaign";
import { useAllControlGroupsQuery } from "@/entities/control-group";
import { useAllEmployeesQuery } from "@/entities/employee";
import { applyFormApiError } from "@/shared/api/errors";
import type { CampaignDetailResponse, CampaignUpdate } from "@/shared/api/types";

import {
  buildCampaignCreatePayload,
  buildCampaignUpdatePayload,
  campaignToDraft,
  createInitialCampaignDraft,
  getInitials,
  mapCampaignApiFieldErrors,
  validateCampaignDates,
  validateCampaignForm,
  type CampaignFormErrors,
} from "../lib/campaign";
import type { CampaignAdminOption, CampaignDraft } from "../model/campaign-data";
import { useCampaignLifecycleActions } from "./useCampaignLifecycleActions";

export type UseCampaignEditorParams = {
  campaign: CampaignDetailResponse | null;
  currentUserId: number | null;
  onNavigateToList: () => void;
  onNavigateToCampaign: (campaignId: number) => void;
};

/** Управляет состоянием формы, запросами контекста и мутациями экрана настройки кампании. */
export function useCampaignEditor({
  campaign,
  currentUserId,
  onNavigateToList,
  onNavigateToCampaign,
}: UseCampaignEditorParams) {
  const { notify } = useToast();

  const isEditMode = campaign !== null;
  const isDraft = !campaign || campaign.status === "draft";
  const isActive = campaign?.status === "active";
  const isDone = campaign?.status === "done";

  const [draft, setDraft] = useState<CampaignDraft>(() =>
    campaign
      ? campaignToDraft(campaign)
      : createInitialCampaignDraft(new Date().getFullYear() + 1, currentUserId),
  );
  const [errors, setErrors] = useState<CampaignFormErrors>({});
  const [formError, setFormError] = useState<string>();
  const [publishOpen, setPublishOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [activeEditPatch, setActiveEditPatch] = useState<CampaignUpdate | null>(null);

  const accountsQuery = useAllAccountsQuery({ system_role: "admin", is_active: true });
  const previewQuery = useCampaignPreviewQuery(campaign?.id, {
    enabled: campaign?.status === "draft",
  });
  const employeesQuery = useAllEmployeesQuery({ status: "active" }, { enabled: !isEditMode });
  const groupsQuery = useAllControlGroupsQuery({ status: "active" }, { enabled: !isEditMode });

  const parsedYear = Number(draft.year.trim());
  const hasValidYear =
    /^\d{4}$/.test(draft.year.trim()) &&
    Number.isInteger(parsedYear) &&
    parsedYear >= 1900 &&
    parsedYear <= 2100;
  const calendarQuery = useCalendarQuery({ year: parsedYear }, { enabled: hasValidYear });

  const createMutation = useCreateCampaignMutation();
  const updateMutation = useUpdateCampaignMutation();
  const {
    publishCampaign,
    completeCampaign,
    deleteCampaign,
    isPublishing,
    isCompleting,
    isDeleting,
  } = useCampaignLifecycleActions();

  const activeAdmins = useMemo(
    () => accountsQuery.data?.items ?? [],
    [accountsQuery.data?.items],
  );

  const adminOptions = useMemo<CampaignAdminOption[]>(() => {
    const options: CampaignAdminOption[] = activeAdmins.map((account) => {
      const label = account.employee_full_name || account.email;
      return {
        id: String(account.id),
        label,
        initials: getInitials(label),
      };
    });

    if (
      campaign &&
      !options.some((option) => option.id === String(campaign.responsible_account_id))
    ) {
      options.push({
        id: String(campaign.responsible_account_id),
        label: campaign.responsible_display_name,
        initials: getInitials(campaign.responsible_display_name),
        isInactive: accountsQuery.isSuccess,
      });
    }

    return options;
  }, [activeAdmins, campaign, accountsQuery.isSuccess]);

  const adminNamesById = useMemo(() => {
    const map = new Map<number, string>();
    for (const option of adminOptions) {
      map.set(Number(option.id), option.label);
    }
    return map;
  }, [adminOptions]);

  const defaultResponsibleId =
    currentUserId && adminOptions.some((option) => option.id === String(currentUserId))
      ? String(currentUserId)
      : (adminOptions[0]?.id ?? "");

  const selectedResponsibleId = draft.responsibleAccountId || defaultResponsibleId;

  const calendarLoaded = useMemo(() => {
    if (campaign?.status === "draft" && previewQuery.data && parsedYear === campaign.year) {
      return previewQuery.data.calendar_loaded;
    }
    return Boolean(calendarQuery.data?.years.some((item) => item.year === parsedYear));
  }, [campaign, previewQuery.data, calendarQuery.data?.years, parsedYear]);

  const calendarHint = !hasValidYear
    ? "Укажите год от 1900 до 2100"
    : calendarQuery.isPending
      ? "Проверяем производственный календарь..."
      : calendarQuery.isError
        ? "Не удалось проверить календарь"
        : calendarLoaded
          ? `Календарь за ${parsedYear} год загружен`
          : `Календарь за ${parsedYear} год ещё не загружен`;

  const datesValid = Object.keys(validateCampaignDates(draft)).length === 0;
  const formErrorsSnapshot = validateCampaignForm(draft);
  const rulesValid = !formErrorsSnapshot.minContinuous && !formErrorsSnapshot.maxPeriods;

  const employeesCount =
    previewQuery.data?.active_employees_total ??
    campaign?.active_employees_total ??
    employeesQuery.data?.total ??
    0;
  const groupsCount =
    previewQuery.data?.active_groups_total ??
    campaign?.active_groups_total ??
    groupsQuery.data?.total ??
    0;
  const blockingReasons = previewQuery.data?.blocking_reasons ?? [];
  const canPublish = campaign
    ? campaign.status === "draft" && (previewQuery.data?.can_publish ?? true)
    : true;

  const isMutating =
    createMutation.isPending ||
    updateMutation.isPending ||
    isDeleting ||
    isPublishing ||
    isCompleting;

  const handleDraftChange = (patch: Partial<CampaignDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setFormError(undefined);
    setErrors((current) => {
      const next = { ...current };
      for (const key of Object.keys(patch) as Array<keyof CampaignDraft>) {
        if (key === "wishFrom" || key === "wishTo") {
          delete next.wishFrom;
          delete next.wishTo;
        } else if (key === "approveFrom" || key === "approveTo") {
          delete next.approveFrom;
          delete next.approveTo;
        } else {
          delete next[key];
        }
      }
      return next;
    });
  };

  const handleMutationError = (error: unknown, fallbackMessage: string) => {
    applyFormApiError(error, {
      fallbackMessage,
      onFieldErrors: (serverFields) => {
        const { mapped, hasAny } = mapCampaignApiFieldErrors(serverFields);
        if (hasAny) {
          setErrors(mapped);
        }
        return hasAny;
      },
      onFormError: (message) => {
        setFormError(message);
        notify({ title: fallbackMessage, description: message, tone: "error" });
      },
    });
  };

  const validateBeforeSubmit = (): boolean => {
    const nextErrors = validateCampaignForm(draft);
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return false;
    }
    setErrors({});
    setFormError(undefined);
    return true;
  };

  const handleSave = async () => {
    if (isDone || !validateBeforeSubmit()) return;

    if (!campaign) {
      const responsibleFallback = selectedResponsibleId ? Number(selectedResponsibleId) : null;
      const payload = buildCampaignCreatePayload(draft, responsibleFallback);
      try {
        const created = await createMutation.mutateAsync(payload);
        notify({
          title: "Черновик сохранён",
          description: `Кампания ${created.year}`,
          tone: "success",
        });
        onNavigateToCampaign(created.id);
      } catch (error) {
        handleMutationError(error, "Не удалось создать кампанию");
      }
      return;
    }

    const patch = buildCampaignUpdatePayload(campaign, draft, { omitYear: isActive });
    if (Object.keys(patch).length === 0) {
      notify({ title: "Изменений нет", tone: "info" });
      return;
    }

    if (isActive) {
      setActiveEditPatch(patch);
      return;
    }

    try {
      await updateMutation.mutateAsync({ campaignId: campaign.id, payload: patch });
      notify({
        title: "Изменения сохранены",
        description: `Кампания ${draft.year}`,
        tone: "success",
      });
    } catch (error) {
      handleMutationError(error, "Не удалось обновить кампанию");
    }
  };

  const handleConfirmActiveEdit = async (commentText: string) => {
    if (!campaign || !activeEditPatch) return;
    try {
      await updateMutation.mutateAsync({
        campaignId: campaign.id,
        payload: {
          ...activeEditPatch,
          confirm_active_edit: true,
          comment: commentText.trim() || null,
        },
      });
      setActiveEditPatch(null);
      notify({
        title: "Параметры активной кампании обновлены",
        description: `Кампания ${campaign.year}`,
        tone: "success",
      });
    } catch (error) {
      setActiveEditPatch(null);
      handleMutationError(error, "Не удалось обновить активную кампанию");
    }
  };

  const closeActiveEditModal = useCallback(() => {
    if (!updateMutation.isPending) setActiveEditPatch(null);
  }, [updateMutation.isPending]);

  const closePublishModal = useCallback(() => {
    if (!createMutation.isPending && !updateMutation.isPending && !isPublishing) {
      setPublishOpen(false);
    }
  }, [createMutation.isPending, updateMutation.isPending, isPublishing]);

  const closeDeleteModal = useCallback(() => {
    if (!isDeleting) setDeleteOpen(false);
  }, [isDeleting]);

  const closeCompleteModal = useCallback(() => {
    if (!isCompleting) setCompleteOpen(false);
  }, [isCompleting]);

  const handleOpenPublish = () => {
    if (!validateBeforeSubmit()) return;
    setPublishOpen(true);
  };

  const handleConfirmPublish = async () => {
    const onPublishError = (error: unknown) => {
      handleMutationError(error, "Не удалось опубликовать кампанию");
    };

    if (!campaign) {
      const responsibleFallback = selectedResponsibleId ? Number(selectedResponsibleId) : null;
      const createPayload = buildCampaignCreatePayload(draft, responsibleFallback);
      let createdId: number | null = null;
      try {
        const created = await createMutation.mutateAsync(createPayload);
        createdId = created.id;
        const ok = await publishCampaign(
          { id: created.id, year: created.year },
          { onError: onPublishError },
        );
        setPublishOpen(false);
        if (ok) {
          onNavigateToList();
        } else {
          onNavigateToCampaign(created.id);
        }
      } catch (error) {
        setPublishOpen(false);
        onPublishError(error);
        if (createdId !== null) {
          onNavigateToCampaign(createdId);
        }
      }
      return;
    }

    try {
      const patch = buildCampaignUpdatePayload(campaign, draft);
      if (Object.keys(patch).length > 0) {
        await updateMutation.mutateAsync({ campaignId: campaign.id, payload: patch });
      }
      const targetYear = Number(draft.year.trim()) || campaign.year;
      const ok = await publishCampaign(
        { id: campaign.id, year: targetYear },
        { onError: onPublishError },
      );
      setPublishOpen(false);
      if (ok) {
        onNavigateToList();
      }
    } catch (error) {
      setPublishOpen(false);
      onPublishError(error);
    }
  };

  const handleConfirmDelete = async () => {
    if (!campaign) return;
    const ok = await deleteCampaign({ id: campaign.id, year: campaign.year });
    setDeleteOpen(false);
    if (ok) {
      onNavigateToList();
    }
  };

  const handleConfirmComplete = async () => {
    if (!campaign) return;
    await completeCampaign({ id: campaign.id, year: campaign.year });
    setCompleteOpen(false);
  };

  const heading = campaign ? `Кампания ${campaign.year}` : "Новая кампания";
  const statusLabel = campaign
    ? CAMPAIGN_STATUS_META[campaign.status].label.toLowerCase()
    : "черновик";
  const subtitleYear = campaign ? String(campaign.year) : draft.year.trim() || "—";

  return {
    draft,
    errors,
    formError,
    isDraft,
    isActive,
    isDone,
    heading,
    subtitle: `Кампании · ${subtitleYear} · ${statusLabel}`,
    adminOptions,
    adminNamesById,
    selectedResponsibleId,
    calendarLoaded,
    calendarLoading: calendarQuery.isPending,
    calendarHint,
    datesValid,
    rulesValid,
    employeesCount,
    groupsCount,
    unassignedEmployeesCount: previewQuery.data?.unassigned_employees_count,
    blockingReasons,
    canPublish,
    isMutating,
    isCreating: createMutation.isPending,
    isUpdating: updateMutation.isPending,
    isPublishingModalPending:
      createMutation.isPending || updateMutation.isPending || isPublishing,
    isDeleting,
    isCompleting,
    publishOpen,
    deleteOpen,
    completeOpen,
    activeEditPatch,
    setDeleteOpen,
    setCompleteOpen,
    handleDraftChange,
    handleSave,
    handleConfirmActiveEdit,
    handleOpenPublish,
    handleConfirmPublish,
    handleConfirmDelete,
    handleConfirmComplete,
    closeActiveEditModal,
    closePublishModal,
    closeDeleteModal,
    closeCompleteModal,
  };
}
