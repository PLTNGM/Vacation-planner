import { useState } from "react";

import { useToast } from "@/app/providers/useToast";
import { useUpdateControlGroupMutation } from "@/entities/control-group";
import { isApiError } from "@/shared/api/errors";
import { Button, Input, Modal } from "@/shared/ui";

type EditGroupModalProps = {
  groupId: number;
  initialName: string;
  initialDescription: string | null;
  onClose: () => void;
};

/** Модалка редактирования названия и описания контрольной группы (`PATCH /control-groups/{id}`). */
export function EditGroupModal({
  groupId,
  initialName,
  initialDescription,
  onClose,
}: EditGroupModalProps) {
  const { notify } = useToast();
  const updateMutation = useUpdateControlGroupMutation();

  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription ?? "");
  const [nameError, setNameError] = useState<string>();
  const [descriptionError, setDescriptionError] = useState<string>();
  const [formError, setFormError] = useState<string>();

  const submit = async () => {
    const trimmedName = name.trim();
    const trimmedDescription = description.trim();

    if (!trimmedName) {
      setNameError("Укажите название контрольной группы");
      return;
    }
    if (trimmedName.length > 150) {
      setNameError("Название не должно превышать 150 символов");
      return;
    }
    if (trimmedDescription.length > 255) {
      setDescriptionError("Описание не должно превышать 255 символов");
      return;
    }

    setNameError(undefined);
    setDescriptionError(undefined);
    setFormError(undefined);

    try {
      await updateMutation.mutateAsync({
        groupId,
        payload: {
          name: trimmedName,
          description: trimmedDescription || null,
        },
      });
      notify({
        title: "Группа обновлена",
        description: trimmedName,
        tone: "success",
      });
      onClose();
    } catch (error) {
      if (isApiError(error)) {
        if (error.isValidation) {
          const serverFields = error.fieldErrors();
          setNameError(serverFields.name);
          setDescriptionError(serverFields.description);
          if (!serverFields.name && !serverFields.description) {
            setFormError(error.message);
          }
          return;
        }
        setFormError(error.message);
        return;
      }
      setFormError("Не удалось сохранить изменения");
    }
  };

  return (
    <Modal
      open
      title="Редактировать группу"
      description="Название и описание контрольной группы"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={updateMutation.isPending}>
            Отмена
          </Button>
          <Button
            onClick={() => {
              void submit();
            }}
            disabled={updateMutation.isPending}
          >
            {updateMutation.isPending ? "Сохранение..." : "Сохранить"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 pb-2">
        {formError ? (
          <p
            role="alert"
            className="rounded-control border border-danger/30 bg-danger/5 px-3 py-2 text-caption text-danger"
          >
            {formError}
          </p>
        ) : null}

        <Input
          label="Название"
          required
          value={name}
          error={nameError}
          onChange={(event) => {
            setName(event.target.value);
            setNameError(undefined);
            setFormError(undefined);
          }}
        />

        <Input
          label="Описание"
          value={description}
          placeholder="Краткое описание контура или отдела"
          error={descriptionError}
          onChange={(event) => {
            setDescription(event.target.value);
            setDescriptionError(undefined);
            setFormError(undefined);
          }}
        />
      </div>
    </Modal>
  );
}
