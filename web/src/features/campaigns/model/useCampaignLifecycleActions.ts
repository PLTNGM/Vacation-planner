import { useCallback } from "react";

import { useToast } from "@/app/providers/useToast";
import {
  useCompleteCampaignMutation,
  useDeleteCampaignMutation,
  usePublishCampaignMutation,
} from "@/entities/campaign";
import { isApiError } from "@/shared/api/errors";

export type CampaignLifecycleTarget = {
  id: number;
  year: number;
};

export type CampaignLifecycleActionOptions = {
  onError?: (error: unknown) => void;
};

/** Общие мутации жизненного цикла кампании (publish, complete, delete) с тостами и обработкой ошибок. */
export function useCampaignLifecycleActions() {
  const { notify } = useToast();
  const publishMutation = usePublishCampaignMutation();
  const completeMutation = useCompleteCampaignMutation();
  const deleteMutation = useDeleteCampaignMutation();

  const runAction = useCallback(
    async (
      execute: () => Promise<unknown>,
      successToast: { title: string; description?: string },
      errorTitle: string,
      options?: CampaignLifecycleActionOptions,
    ): Promise<boolean> => {
      try {
        await execute();
        notify({ ...successToast, tone: "success" });
        return true;
      } catch (error) {
        if (options?.onError) {
          options.onError(error);
        } else {
          notify({
            title: errorTitle,
            description: isApiError(error) ? error.message : "Попробуйте повторить позже",
            tone: "error",
          });
        }
        return false;
      }
    },
    [notify],
  );

  const publishCampaign = useCallback(
    (target: CampaignLifecycleTarget, options?: CampaignLifecycleActionOptions) =>
      runAction(
        () => publishMutation.mutateAsync({ campaignId: target.id }),
        {
          title: `Кампания ${target.year} опубликована`,
          description: "Сотрудники теперь могут планировать отпуска на этот год",
        },
        "Не удалось опубликовать кампанию",
        options,
      ),
    [publishMutation, runAction],
  );

  const completeCampaign = useCallback(
    (target: CampaignLifecycleTarget, options?: CampaignLifecycleActionOptions) =>
      runAction(
        () => completeMutation.mutateAsync({ campaignId: target.id }),
        {
          title: `Кампания ${target.year} завершена`,
          description: "Кампания переведена в режим только для чтения",
        },
        "Не удалось завершить кампанию",
        options,
      ),
    [completeMutation, runAction],
  );

  const deleteCampaign = useCallback(
    (target: CampaignLifecycleTarget, options?: CampaignLifecycleActionOptions) =>
      runAction(
        () => deleteMutation.mutateAsync(target.id),
        { title: `Черновик ${target.year} удалён` },
        "Не удалось удалить черновик",
        options,
      ),
    [deleteMutation, runAction],
  );

  return {
    publishCampaign,
    completeCampaign,
    deleteCampaign,
    isPublishing: publishMutation.isPending,
    isCompleting: completeMutation.isPending,
    isDeleting: deleteMutation.isPending,
  };
}
