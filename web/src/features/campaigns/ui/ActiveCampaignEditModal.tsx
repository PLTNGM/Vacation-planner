import { useCallback, useState } from "react";

import { Button, Input, Modal } from "@/shared/ui";

type ActiveCampaignEditModalProps = {
  year: number;
  isLoading?: boolean;
  onClose: () => void;
  onConfirm: (comment: string) => void;
};

/** Модальное окно подтверждения правки активной кампании с комментарием для аудита. */
export function ActiveCampaignEditModal({
  year,
  isLoading = false,
  onClose,
  onConfirm,
}: ActiveCampaignEditModalProps) {
  const [comment, setComment] = useState("");
  const handleClose = useCallback(() => {
    if (!isLoading) onClose();
  }, [isLoading, onClose]);

  return (
    <Modal
      open
      title="Подтвердите изменение активной кампании"
      description={`Кампания за ${year} год уже активна. Изменения зафиксируются в истории.`}
      onClose={handleClose}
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
