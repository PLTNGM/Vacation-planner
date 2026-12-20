import { Button, Modal } from "@/shared/ui";

type CampaignPublishModalProps = {
  year: string;
  employees: number;
  isLoading?: boolean;
  onClose: () => void;
  onConfirm: () => void;
};

/** Подтверждение публикации кампании (A8, шаг 7). */
export function CampaignPublishModal({
  year,
  employees,
  isLoading = false,
  onClose,
  onConfirm,
}: CampaignPublishModalProps) {
  return (
    <Modal
      open
      title={`Опубликовать кампанию ${year}?`}
      description="После публикации кампания перейдёт в статус «Активна»"
      onClose={() => {
        if (!isLoading) onClose();
      }}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isLoading}>
            Отмена
          </Button>
          <Button onClick={onConfirm} disabled={isLoading}>
            {isLoading ? "Публикация..." : "Опубликовать"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 pb-2 text-cell text-ink-soft">
        <p>
          Кампания станет активной сразу после подтверждения — пожелания смогут вносить{" "}
          {employees} сотрудников.
        </p>
        <div className="rounded-control bg-accent-soft px-4 py-3 text-[11.5px] leading-[15px] text-ink">
          Основные даты после публикации можно изменить только с подтверждением — изменения
          фиксируются в истории кампании.
        </div>
      </div>
    </Modal>
  );
}
