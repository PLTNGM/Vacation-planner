import { Button } from "../Button/Button";
import { Modal } from "./Modal";

export type ConfirmModalProps = {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  isLoading?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
};

/** Модальное окно подтверждения опасного или изменяющего статус действия. */
export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = "Подтвердить",
  cancelLabel = "Отмена",
  isLoading = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const handleClose = () => {
    if (!isLoading) {
      onCancel();
    }
  };

  return (
    <Modal
      open={open}
      title={title}
      onClose={handleClose}
      className="max-w-[480px]"
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={isLoading}>
            {cancelLabel}
          </Button>
          <Button
            onClick={() => {
              void onConfirm();
            }}
            disabled={isLoading}
          >
            {isLoading ? "Выполнение..." : confirmLabel}
          </Button>
        </>
      }
    >
      {description ? <p className="pb-2 text-body text-ink-soft">{description}</p> : null}
    </Modal>
  );
}
