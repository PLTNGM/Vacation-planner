import { zodResolver } from "@hookform/resolvers/zod";
import { Check, KeyRound, Lock } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { z } from "zod";

import { useAuth } from "@/app/providers/useAuth";
import { useToast } from "@/app/providers/useToast";
import { applyFormApiError } from "@/shared/api/errors";
import { getHomeRouteForRole } from "@/shared/config/permissions";
import { Button, Input, Logo } from "@/shared/ui";

const registerSchema = z
  .object({
    invite_token: z.string().trim().min(1, "Укажите токен приглашения"),
    password: z
      .string()
      .min(8, "Пароль должен содержать не менее 8 символов")
      .max(128, "Пароль должен содержать не более 128 символов")
      .refine((value) => value.trim().length > 0, "Пароль не может состоять только из пробелов"),
    confirmPassword: z.string().min(1, "Повторите пароль"),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: "Пароли не совпадают",
    path: ["confirmPassword"],
  });

type RegisterValues = z.infer<typeof registerSchema>;

const features = [
  "Учётная запись создаётся по приглашению администратора",
  "Пароль задаётся самим сотрудником",
  "После регистрации сразу открывается рабочий кабинет",
] as const;

/** Регистрация сотрудника по одноразовому пригласительному токену (`/register?token=...`). */
export function RegisterPage() {
  const currentYear = new Date().getFullYear();
  const [searchParams] = useSearchParams();
  const initialToken = searchParams.get("token") ?? "";
  const { registerByInvite } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      invite_token: initialToken,
      password: "",
      confirmPassword: "",
    },
  });

  const onSubmit = async (values: RegisterValues) => {
    setServerError(null);
    try {
      const registeredUser = await registerByInvite(
        values.invite_token.trim(),
        values.password,
        true,
      );
      notify({ title: "Регистрация завершена", tone: "success" });
      navigate(getHomeRouteForRole(registeredUser.systemRole), { replace: true });
    } catch (error) {
      applyFormApiError(error, {
        fallbackMessage: "Не удалось завершить регистрацию. Попробуйте ещё раз.",
        onFieldErrors: (fieldErrors) => {
          let hasMappedField = false;
          if (fieldErrors.invite_token) {
            setError("invite_token", { message: fieldErrors.invite_token });
            hasMappedField = true;
          }
          if (fieldErrors.password) {
            setError("password", { message: fieldErrors.password });
            hasMappedField = true;
          }
          return hasMappedField;
        },
        onFormError: setServerError,
      });
    }
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-page">
      <div className="h-1 w-full shrink-0 bg-accent" />

      <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,880px)_1fr]">
        <section className="relative hidden min-h-0 flex-col justify-between overflow-hidden bg-ink px-16 py-14 lg:flex">
          <div className="flex items-center gap-4">
            <Logo size={56} />
            <div>
              <p className="text-[24px] leading-none font-bold text-onDark">
                Планирование отпусков
              </p>
              <p className="mt-2 text-cell text-onDark-muted">Регистрация по приглашению</p>
            </div>
          </div>

          <div className="max-w-[520px]">
            <p className="text-[40px] leading-[1.15] font-bold tracking-[-0.02em] text-onDark">
              Создайте учётную запись по приглашению.
            </p>
            <p className="mt-5 text-body text-onDark-muted">
              Администратор уже завёл вашу карточку сотрудника и выпустил одноразовый токен
              приглашения. Задайте пароль — и можно приступать к планированию отпусков.
            </p>

            <ul className="mt-10 flex flex-col gap-4">
              {features.map((feature) => (
                <li key={feature} className="flex items-center gap-3 text-body text-onDark">
                  <Check aria-hidden size={16} strokeWidth={2} className="text-accent" />
                  {feature}
                </li>
              ))}
            </ul>
          </div>

          <div className="flex items-center gap-3 rounded-button bg-dark-pill px-4 py-3">
            <span className="h-2 w-2 shrink-0 rounded-pill bg-accent" aria-hidden />
            <div>
              <p className="text-cell font-semibold text-onDark">
                Планирование отпусков · {currentYear}
              </p>
              <p className="text-micro text-onDark-muted">
                Контроль пересечений, баланс дней и график отпусков
              </p>
            </div>
          </div>
        </section>

        <section className="flex min-h-0 overflow-y-auto px-6 py-12">
          <div className="m-auto w-full max-w-[560px] rounded-card bg-surface p-8">
            <h1 className="text-h1 font-bold text-ink">Регистрация по приглашению</h1>
            <p className="mt-2 text-caption text-muted">
              Создание учётной записи сотрудника по пригласительному токену
            </p>

            <form className="mt-8 flex flex-col gap-5" onSubmit={handleSubmit(onSubmit)} noValidate>
              {serverError ? (
                <div
                  role="alert"
                  className="rounded-control border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-caption text-danger"
                >
                  {serverError}
                </div>
              ) : null}

              <Input
                label="Токен приглашения"
                autoComplete="off"
                placeholder="Вставьте токен из приглашения"
                icon={<KeyRound aria-hidden size={14} strokeWidth={1.5} />}
                error={errors.invite_token?.message}
                {...register("invite_token")}
              />

              <Input
                label="Пароль"
                type="password"
                autoComplete="new-password"
                placeholder="Не менее 8 символов"
                icon={<Lock aria-hidden size={14} strokeWidth={1.5} />}
                error={errors.password?.message}
                {...register("password")}
              />

              <Input
                label="Повторите пароль"
                type="password"
                autoComplete="new-password"
                placeholder="Ещё раз пароль"
                icon={<Lock aria-hidden size={14} strokeWidth={1.5} />}
                error={errors.confirmPassword?.message}
                {...register("confirmPassword")}
              />

              <Button
                type="submit"
                fullWidth
                className="h-12 text-login-cta"
                disabled={isSubmitting}
              >
                Зарегистрироваться
              </Button>
            </form>

            <p className="mt-6 text-center text-cell text-muted">
              Уже есть учётная запись?{" "}
              <Link to="/login" className="font-semibold text-ink hover:underline">
                Войти
              </Link>
            </p>

            <p className="mt-4 text-center text-micro text-faint">
              Токен действует ограниченное время и может быть использован только один раз.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
