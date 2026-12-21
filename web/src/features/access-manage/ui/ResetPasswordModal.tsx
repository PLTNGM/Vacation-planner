import { zodResolver } from "@hookform/resolvers/zod";
import { Lock } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { useToast } from "@/app/providers/useToast";
import { useResetAccountPasswordMutation } from "@/entities/account";
import { applyFormApiError } from "@/shared/api/errors";
import type { AccountResponse } from "@/shared/api/types";
import { Button, Input, Modal } from "@/shared/ui";

import { getAccountDisplayName } from "../model/access";

const resetPasswordSchema = z
  .object({
    new_password: z
      .string()
      .min(8, "Пароль должен содержать не менее 8 символов")
      .max(128, "Пароль должен содержать не более 128 символов")
      .refine((value) => value.trim().length > 0, "Пароль не может состоять только из пробелов"),
    confirm_password: z.string().min(1, "Повторите пароль"),
  })
  .refine((values) => values.new_password === values.confirm_password, {
    message: "Пароли не совпадают",
    path: ["confirm_password"],
  });

type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;

type ResetPasswordModalProps = {
  account: AccountResponse;
  onClose: () => void;
};

/** Модальное окно административного сброса пароля учётной записи (A11). */
export function ResetPasswordModal({ account, onClose }: ResetPasswordModalProps) {
  const { notify } = useToast();
  const resetMutation = useResetAccountPasswordMutation();
  const [serverError, setServerError] = useState<string | null>(null);
  const displayName = getAccountDisplayName(account);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { new_password: "", confirm_password: "" },
  });

  const onSubmit = async (values: ResetPasswordValues) => {
    setServerError(null);
    try {
      await resetMutation.mutateAsync({
        accountId: account.id,
        payload: { new_password: values.new_password },
      });
      notify({
        title: "Пароль сброшен",
        description: `${displayName} · активные сессии отозваны`,
        tone: "success",
      });
      onClose();
    } catch (error) {
      applyFormApiError(error, {
        fallbackMessage: "Не удалось сбросить пароль. Попробуйте ещё раз.",
        onFieldErrors: (fieldErrors) => {
          if (fieldErrors.new_password) {
            setError("new_password", { message: fieldErrors.new_password });
            return true;
          }
          return false;
        },
        onFormError: setServerError,
      });
    }
  };

  return (
    <Modal
      open
      title="Сбросить пароль"
      description={`${displayName} · ${account.email}`}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
            Отмена
          </Button>
          <Button type="submit" form="reset-password-form" disabled={isSubmitting}>
            {isSubmitting ? "Сохраняем…" : "Сбросить пароль"}
          </Button>
        </>
      }
    >
      <form
        id="reset-password-form"
        className="flex flex-col gap-4 pb-2"
        onSubmit={handleSubmit(onSubmit)}
        noValidate
      >
        {serverError ? (
          <div
            role="alert"
            className="rounded-control border border-danger-border bg-danger-soft px-3.5 py-2.5 text-micro text-danger"
          >
            {serverError}
          </div>
        ) : null}

        <Input
          label="Новый пароль"
          type="password"
          autoComplete="new-password"
          placeholder="Не менее 8 символов"
          icon={<Lock aria-hidden size={14} strokeWidth={1.5} />}
          error={errors.new_password?.message}
          {...register("new_password")}
        />

        <Input
          label="Повторите пароль"
          type="password"
          autoComplete="new-password"
          placeholder="Ещё раз пароль"
          icon={<Lock aria-hidden size={14} strokeWidth={1.5} />}
          error={errors.confirm_password?.message}
          {...register("confirm_password")}
        />

        <p className="text-micro text-muted">
          После сброса все активные сессии пользователя будут завершены.
        </p>
      </form>
    </Modal>
  );
}
