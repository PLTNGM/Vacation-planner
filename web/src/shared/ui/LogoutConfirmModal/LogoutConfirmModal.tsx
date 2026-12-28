import { ConfirmModal } from "../Modal/ConfirmModal";

export type LogoutConfirmModalProps = {
  open: boolean;
  isLoading?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
};

/** Модальное окно подтверждения выхода из профиля. */
export function LogoutConfirmModal({
  open,
  isLoading = false,
  onConfirm,
  onCancel,
}: LogoutConfirmModalProps) {
  return (
    <ConfirmModal
      open={open}
      title="Выйти из профиля?"
      description="Вы уверены, что хотите выйти? Для продолжения работы потребуется снова войти в систему."
      confirmLabel="Выйти"
      cancelLabel="Остаться"
      isLoading={isLoading}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
