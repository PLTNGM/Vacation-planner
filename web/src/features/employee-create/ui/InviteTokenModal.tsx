import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { useToast } from "@/app/providers/useToast";
import type { AccountInviteCreatedResponse } from "@/shared/api/types";
import { roleLabels } from "@/shared/config/permissions";
import { Button, Modal } from "@/shared/ui";

type InviteTokenModalProps = {
  invite: AccountInviteCreatedResponse;
  onClose: () => void;
};

/** Модалка с одноразовым токеном приглашения: показывается только один раз. */
export function InviteTokenModal({ invite, onClose }: InviteTokenModalProps) {
  const { notify } = useToast();
  const [tokenCopied, setTokenCopied] = useState(false);

  const handleCopyToken = async () => {
    try {
      await navigator.clipboard.writeText(invite.invite_token);
      setTokenCopied(true);
      notify({
        title: "Токен скопирован",
        tone: "success",
      });
    } catch {
      notify({
        title: "Не удалось скопировать токен",
        description: "Скопируйте токен вручную из поля",
        tone: "error",
      });
    }
  };

  return (
    <Modal
      open
      title="Приглашение создано"
      description={`${invite.employee_full_name} · ${invite.employee_email} · ${roleLabels[invite.system_role]}`}
      onClose={onClose}
      footer={
        <>
          <Button
            variant="secondary"
            onClick={() => {
              void handleCopyToken();
            }}
          >
            {tokenCopied ? (
              <>
                <Check aria-hidden size={15} strokeWidth={2} />
                Скопировано
              </>
            ) : (
              <>
                <Copy aria-hidden size={15} strokeWidth={2} />
                Скопировать токен
              </>
            )}
          </Button>
          <Button onClick={onClose}>К списку сотрудников</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 pb-2">
        <p className="text-body text-muted">
          Одноразовый токен приглашения показывается только один раз. Передайте его сотруднику для
          регистрации в системе.
        </p>
        <div className="rounded-control border border-line bg-surface-soft px-3.5 py-2.5">
          <p className="text-micro font-medium text-muted">Токен приглашения</p>
          <code className="mt-1 block break-all font-mono text-[13px] text-ink">
            {invite.invite_token}
          </code>
        </div>
        <Link
          to={`/register?token=${encodeURIComponent(invite.invite_token)}`}
          className="text-caption font-semibold text-ink hover:underline"
        >
          Открыть страницу регистрации
        </Link>
      </div>
    </Modal>
  );
}
