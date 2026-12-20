import { useCallback, useMemo, useState } from "react";

import { useNavigate, useParams } from "react-router-dom";

import { useAuth } from "@/app/providers/useAuth";
import { useToast } from "@/app/providers/useToast";
import { useAllAccountsQuery } from "@/entities/account";
import { useCalendarQuery } from "@/entities/calendar";
import {
  CAMPAIGN_STATUS_META,
  useCampaignPreviewQuery,
  useCampaignQuery,
  useCompleteCampaignMutation,
  useCreateCampaignMutation,
  useDeleteCampaignMutation,
  usePublishCampaignMutation,
  useUpdateCampaignMutation,
} from "@/entities/campaign";
import { useAllControlGroupsQuery } from "@/entities/control-group";
import { useAllEmployeesQuery } from "@/entities/employee";
import {
  buildCampaignCreatePayload,
  buildCampaignUpdatePayload,
  type CampaignAdminOption,
  type CampaignDraft,
  type CampaignFormErrors,
  CampaignFormCard,
  CampaignHistoryCard,
  CampaignPreviewCard,
  CampaignPublishCard,
  CampaignPublishModal,
  campaignToDraft,
  createInitialCampaignDraft,
  getInitials,
  mapCampaignApiFieldErrors,
  validateCampaignDates,
  validateCampaignForm,
} from "@/features/campaigns";
import { applyFormApiError, isApiError } from "@/shared/api/errors";
import type { CampaignDetailResponse, CampaignUpdate } from "@/shared/api/types";
import { Button, ConfirmModal, EmptyState, Input, Modal, Skeleton } from "@/shared/ui";

/**
 * A8 · Создание и редактирование кампании планирования (`/admin/campaigns/new`, `/admin/campaigns/:campaignId`).
 * Поддерживает создание черновика, правку черновика/активной кампании (с подтверждением и комментарием)
 * и режим только для чтения для завершённых кампаний.
 */
export function CampaignCreatePage() {
  const { campaignId } = useParams();
  const navigate = useNavigate();

  if (campaignId === undefined) {
    return <CampaignEditor key="create" campaign={null} />;
  }

  const parsedId = Number(campaignId);
  const validCampaignId =
    Number.isInteger(parsedId) && parsedId >= 1 ? parsedId : undefined;

  if (validCampaignId === undefined) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <EmptyState
          title="Кампания не найдена"
          description="Некорректный идентификатор кампании."
          action={
            <Button variant="secondary" onClick={() => navigate("/admin/campaigns")}>
              К списку кампаний
            </Button>
          }
        />
      </div>
    );
  }

  return <CampaignEditLoader campaignId={validCampaignId} />;
}

function CampaignEditLoader({ campaignId }: { campaignId: number }) {
  const navigate = useNavigate();
  const campaignQuery = useCampaignQuery(campaignId);

  if (campaignQuery.isPending) {
    return (
      <div aria-label="Загрузка карточки кампании" className="flex min-h-0 flex-1 flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-2">
            <Skeleton className="h-9 w-64" />
            <Skeleton className="h-4 w-48" />
          </div>
          <Skeleton className="h-11 w-44" />
        </div>
        <div className="grid min-h-0 flex-1 gap-5 xl:grid-cols-[minmax(0,1010px)_minmax(340px,506px)]">
          <div className="flex flex-col gap-4">
            <Skeleton className="h-[520px] w-full rounded-card" />
            <Skeleton className="h-[140px] w-full rounded-card" />
          </div>
          <div className="flex flex-col gap-4">
            <Skeleton className="h-[360px] w-full rounded-card" />
            <Skeleton className="h-[300px] w-full rounded-card" />
          </div>
        </div>
      </div>
    );
  }

  if (campaignQuery.isError || !campaignQuery.data) {
    const isNotFound = isApiError(campaignQuery.error) && campaignQuery.error.status === 404;
    const errorMessage = isApiError(campaignQuery.error)
      ? campaignQuery.error.message
      : "Проверьте соединение и попробуйте снова";

    return (
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <EmptyState
          title={isNotFound ? "Кампания не найдена" : "Не удалось загрузить кампанию"}
          description={
            isNotFound ? "Возможно, черновик был удалён или кампания не существует." : errorMessage
          }
          action={
            isNotFound ? (
              <Button variant="secondary" onClick={() => navigate("/admin/campaigns")}>
                К списку кампаний
              </Button>
            ) : (
              <Button
                variant="secondary"
                onClick={() => {
                  void campaignQuery.refetch();
                }}
              >
                Повторить
              </Button>
            )
          }
        />
      </div>
    );
  }

  const campaign = campaignQuery.data;
  return <CampaignEditor key={`campaign-${campaign.id}-${campaign.updated_at}`} campaign={campaign} />;
}

function CampaignEditor({ campaign }: { campaign: CampaignDetailResponse | null }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { notify } = useToast();

  const isEditMode = campaign !== null;
  const isDraft = !campaign || campaign.status === "draft";
  const isActive = campaign?.status === "active";
  const isDone = campaign?.status === "done";

  const [draft, setDraft] = useState<CampaignDraft>(() =>
    campaign
      ? campaignToDraft(campaign)
      : createInitialCampaignDraft(new Date().getFullYear() + 1, user?.id ?? null),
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
  const deleteMutation = useDeleteCampaignMutation();
  const publishMutation = usePublishCampaignMutation();
  const completeMutation = useCompleteCampaignMutation();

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
    user?.id && adminOptions.some((option) => option.id === String(user.id))
      ? String(user.id)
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
    deleteMutation.isPending ||
    publishMutation.isPending ||
    completeMutation.isPending;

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
        navigate(`/admin/campaigns/${created.id}`);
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
    if (!updateMutation.isPending) {
      setActiveEditPatch(null);
    }
  }, [updateMutation.isPending]);

  const closePublishModal = useCallback(() => {
    setPublishOpen(false);
  }, []);

  const closeDeleteModal = useCallback(() => {
    if (!deleteMutation.isPending) {
      setDeleteOpen(false);
    }
  }, [deleteMutation.isPending]);

  const closeCompleteModal = useCallback(() => {
    if (!completeMutation.isPending) {
      setCompleteOpen(false);
    }
  }, [completeMutation.isPending]);

  const handleOpenPublish = () => {
    if (!validateBeforeSubmit()) return;
    setPublishOpen(true);
  };

  const handleConfirmPublish = async () => {
    if (!campaign) {
      const responsibleFallback = selectedResponsibleId ? Number(selectedResponsibleId) : null;
      const createPayload = buildCampaignCreatePayload(draft, responsibleFallback);
      let createdId: number | null = null;
      try {
        const created = await createMutation.mutateAsync(createPayload);
        createdId = created.id;
        await publishMutation.mutateAsync({ campaignId: created.id });
        setPublishOpen(false);
        notify({
          title: `Кампания ${created.year} опубликована`,
          description: "Сотрудники теперь могут планировать отпуска на этот год",
          tone: "success",
        });
        navigate("/admin/campaigns");
      } catch (error) {
        setPublishOpen(false);
        handleMutationError(error, "Не удалось опубликовать кампанию");
        if (createdId !== null) {
          navigate(`/admin/campaigns/${createdId}`);
        }
      }
      return;
    }

    try {
      const patch = buildCampaignUpdatePayload(campaign, draft);
      if (Object.keys(patch).length > 0) {
        await updateMutation.mutateAsync({ campaignId: campaign.id, payload: patch });
      }
      await publishMutation.mutateAsync({ campaignId: campaign.id });
      setPublishOpen(false);
      notify({
        title: `Кампания ${draft.year} опубликована`,
        description: "Сотрудники теперь могут планировать отпуска на этот год",
        tone: "success",
      });
      navigate("/admin/campaigns");
    } catch (error) {
      setPublishOpen(false);
      handleMutationError(error, "Не удалось опубликовать кампанию");
    }
  };

  const handleConfirmDelete = async () => {
    if (!campaign) return;
    try {
      await deleteMutation.mutateAsync(campaign.id);
      setDeleteOpen(false);
      notify({ title: `Черновик ${campaign.year} удалён`, tone: "success" });
      navigate("/admin/campaigns");
    } catch (error) {
      setDeleteOpen(false);
      notify({
        title: "Не удалось удалить черновик",
        description: isApiError(error) ? error.message : "Попробуйте повторить позже",
        tone: "error",
      });
    }
  };

  const handleConfirmComplete = async () => {
    if (!campaign) return;
    try {
      await completeMutation.mutateAsync({ campaignId: campaign.id });
      setCompleteOpen(false);
      notify({
        title: `Кампания ${campaign.year} завершена`,
        description: "Кампания переведена в режим только для чтения",
        tone: "success",
      });
    } catch (error) {
      setCompleteOpen(false);
      notify({
        title: "Не удалось завершить кампанию",
        description: isApiError(error) ? error.message : "Попробуйте повторить позже",
        tone: "error",
      });
    }
  };

  const heading = campaign ? `Кампания ${campaign.year}` : "Новая кампания";
  const statusLabel = campaign
    ? CAMPAIGN_STATUS_META[campaign.status].label.toLowerCase()
    : "черновик";
  const subtitleYear = campaign ? String(campaign.year) : draft.year.trim() || "—";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">{heading}</h1>
          <p className="mt-2 text-body text-muted">
            Кампании · {subtitleYear} · {statusLabel}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {!campaign ? (
            <Button
              variant="secondary"
              disabled={isMutating}
              onClick={() => {
                void handleSave();
              }}
            >
              {createMutation.isPending ? "Сохранение..." : "Сохранить черновик"}
            </Button>
          ) : campaign.status === "draft" ? (
            <>
              <Button
                variant="secondary"
                disabled={isMutating}
                onClick={() => setDeleteOpen(true)}
              >
                Удалить черновик
              </Button>
              <Button
                variant="secondary"
                disabled={isMutating}
                onClick={() => navigate(`/admin/campaigns/${campaign.id}/preview`)}
              >
                Предпросмотр
              </Button>
              <Button
                disabled={isMutating}
                onClick={() => {
                  void handleSave();
                }}
              >
                {updateMutation.isPending ? "Сохранение..." : "Сохранить"}
              </Button>
            </>
          ) : campaign.status === "active" ? (
            <>
              <Button
                variant="secondary"
                disabled={isMutating}
                onClick={() => setCompleteOpen(true)}
              >
                Завершить кампанию
              </Button>
              <Button
                disabled={isMutating}
                onClick={() => {
                  void handleSave();
                }}
              >
                {updateMutation.isPending ? "Сохранение..." : "Сохранить изменения"}
              </Button>
            </>
          ) : (
            <Button variant="secondary" onClick={() => navigate("/admin/campaigns")}>
              К списку кампаний
            </Button>
          )}
        </div>
      </header>

      {formError ? (
        <p
          role="alert"
          className="mt-3 rounded-control border border-danger-border bg-danger-soft px-4 py-2.5 text-caption text-danger"
        >
          {formError}
        </p>
      ) : null}

      <div className="mt-4 grid min-h-0 flex-1 gap-5 xl:grid-cols-[minmax(0,1010px)_minmax(340px,506px)]">
        <div className="flex min-h-0 min-w-0 flex-col gap-4">
          <CampaignFormCard
            draft={draft}
            errors={errors}
            adminOptions={adminOptions}
            selectedResponsibleId={selectedResponsibleId}
            calendarHint={calendarHint}
            disabled={isDone}
            yearDisabled={isActive}
            onChange={handleDraftChange}
          />
          <CampaignHistoryCard events={campaign?.events} adminNamesById={adminNamesById} />
        </div>

        <div className="flex min-h-0 flex-col gap-4">
          <CampaignPreviewCard
            yearLabel={draft.year}
            wishTo={draft.wishTo}
            minContinuous={draft.minContinuous}
            maxPeriods={draft.maxPeriods}
            employees={employeesCount}
            groups={groupsCount}
            datesValid={datesValid}
            rulesValid={rulesValid}
            calendarLoaded={calendarLoaded}
            calendarLoading={calendarQuery.isPending}
            status={campaign?.status ?? "draft"}
            unassignedEmployeesCount={previewQuery.data?.unassigned_employees_count}
            blockingReasons={blockingReasons}
          />
          <CampaignPublishCard
            status={campaign?.status ?? "draft"}
            wishTo={draft.wishTo}
            approveTo={draft.approveTo}
            canPublish={canPublish}
            blockingReasons={blockingReasons}
            isSubmitting={isMutating}
            onPublish={isDraft ? handleOpenPublish : undefined}
            onComplete={isActive ? () => setCompleteOpen(true) : undefined}
          />
        </div>
      </div>

      {publishOpen ? (
        <CampaignPublishModal
          year={draft.year}
          employees={employeesCount}
          isLoading={createMutation.isPending || updateMutation.isPending || publishMutation.isPending}
          onClose={closePublishModal}
          onConfirm={() => {
            void handleConfirmPublish();
          }}
        />
      ) : null}

      {activeEditPatch !== null && campaign ? (
        <ActiveCampaignEditModal
          year={campaign.year}
          isLoading={updateMutation.isPending}
          onClose={closeActiveEditModal}
          onConfirm={(commentText) => {
            void handleConfirmActiveEdit(commentText);
          }}
        />
      ) : null}

      <ConfirmModal
        open={deleteOpen}
        title={campaign ? `Удалить черновик кампании ${campaign.year}?` : "Удалить черновик?"}
        description="Черновик и история его событий будут удалены без возможности восстановления."
        confirmLabel="Удалить"
        isLoading={deleteMutation.isPending}
        onConfirm={handleConfirmDelete}
        onCancel={closeDeleteModal}
      />

      <ConfirmModal
        open={completeOpen}
        title={campaign ? `Завершить кампанию ${campaign.year}?` : "Завершить кампанию?"}
        description="После завершения кампания перейдёт в режим только для чтения."
        confirmLabel="Завершить"
        isLoading={completeMutation.isPending}
        onConfirm={handleConfirmComplete}
        onCancel={closeCompleteModal}
      />
    </div>
  );
}

function ActiveCampaignEditModal({
  year,
  isLoading,
  onClose,
  onConfirm,
}: {
  year: number;
  isLoading: boolean;
  onClose: () => void;
  onConfirm: (comment: string) => void;
}) {
  const [comment, setComment] = useState("");

  return (
    <Modal
      open
      title="Подтвердите изменение активной кампании"
      description={`Кампания за ${year} год уже активна. Изменения зафиксируются в истории.`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" disabled={isLoading} onClick={onClose}>
            Отмена
          </Button>
          <Button disabled={isLoading} onClick={() => onConfirm(comment)}>
            {isLoading ? "Сохранение..." : "Подтвердить изменения"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 pb-2">
        <Input
          label="Комментарий (причина изменения)"
          maxLength={500}
          placeholder="Например: продлён приём пожеланий"
          value={comment}
          onChange={(event) => setComment(event.target.value)}
        />
      </div>
    </Modal>
  );
}
