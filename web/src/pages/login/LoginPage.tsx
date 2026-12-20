import { zodResolver } from "@hookform/resolvers/zod";
import { Check, KeyRound, Lock, Mail } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { z } from "zod";

import { useAuth } from "@/app/providers/useAuth";
import { useToast } from "@/app/providers/useToast";
import { AuthLoadingScreen } from "@/app/router/guards/AuthLoadingScreen";
import { usePublicCurrentCampaignQuery } from "@/entities/campaign";
import { applyFormApiError } from "@/shared/api/errors";
import { getHomeRouteForRole } from "@/shared/config/permissions";
import { formatDateRu } from "@/shared/lib/date";
import { Button, Input, Logo } from "@/shared/ui";

function getSafeFrom(state: unknown): string | null {
  const from = (state as { from?: unknown } | null)?.from;
  if (typeof from !== "string") return null;
  if (!from.startsWith("/") || from.startsWith("//") || from === "/login") {
    return null;
  }
  return from;
}

const loginSchema = z.object({
  email: z.string().trim().min(1, "Укажите рабочий e-mail").email("Неверный формат e-mail"),
  password: z.string().min(1, "Введите пароль"),
  rememberMe: z.boolean(),
});

type LoginValues = z.infer<typeof loginSchema>;

const features = [
  "Контрольные группы и роли",
  "Визуализация планирования",
  "Выгрузка в утверждённом формате",
] as const;

export function LoginPage() {
  const currentYear = new Date().getFullYear();
  const { user, isLoading, signIn } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const safeFrom = getSafeFrom(location.state);
  const [serverError, setServerError] = useState<string | null>(null);
  const publicCampaignQuery = usePublicCurrentCampaignQuery({ enabled: !isLoading && !user });
  const publicCampaign = publicCampaignQuery.data?.campaign ?? null;

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "", rememberMe: false },
  });

  if (isLoading) {
    return <AuthLoadingScreen />;
  }

  if (user) {
    return <Navigate to={safeFrom ?? getHomeRouteForRole(user.systemRole)} replace />;
  }

  const onSubmit = async (values: LoginValues) => {
    setServerError(null);
    try {
      const signedInUser = await signIn(values.email, values.password, values.rememberMe);
      notify({ title: "Вы вошли в систему", tone: "success" });
      navigate(safeFrom ?? getHomeRouteForRole(signedInUser.systemRole), { replace: true });
    } catch (error) {
      applyFormApiError(error, {
        fallbackMessage: "Не удалось выполнить вход. Попробуйте ещё раз.",
        onFieldErrors: (fieldErrors) => {
          let hasMappedField = false;
          if (fieldErrors.email) {
            setError("email", { message: fieldErrors.email });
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

  const handleSsoClick = () => {
    notify({ title: "Корпоративный SSO пока не подключён", tone: "info" });
  };

  const handleForgotPassword = () => {
    notify({
      title: "Сброс пароля",
      description: "Обратитесь к администратору для сброса пароля.",
      tone: "info",
    });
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
              <p className="mt-2 text-cell text-onDark-muted">Кабинет администратора</p>
            </div>
          </div>

          <div className="max-w-[520px]">
            <p className="text-[40px] leading-[1.15] font-bold tracking-[-0.02em] text-onDark">
              График отпусков без стресса и ошибок.
            </p>
            <p className="mt-5 text-body text-onDark-muted">
              Планируйте отпуска по контрольным группам, согласуйте заявки и выгружайте
              готовый график.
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
            <h1 className="text-h1 font-bold text-ink">Вход в систему</h1>
            <p className="mt-2 text-caption text-muted">Корпоративная учётная запись</p>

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
                label="Рабочий e-mail"
                type="email"
                autoComplete="email"
                placeholder="name@company.ru"
                icon={<Mail aria-hidden size={14} strokeWidth={1.5} />}
                error={errors.email?.message}
                {...register("email")}
              />

              <Input
                label="Пароль"
                type="password"
                autoComplete="current-password"
                placeholder="••••••••"
                icon={<Lock aria-hidden size={14} strokeWidth={1.5} />}
                error={errors.password?.message}
                {...register("password")}
              />

              <div className="flex items-center justify-between gap-4">
                <label className="flex items-center gap-2 text-cell text-ink-soft">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded-[4px] border border-disabled [accent-color:var(--color-accent)]"
                    {...register("rememberMe")}
                  />
                  Запомнить меня
                </label>
                <button
                  type="button"
                  onClick={handleForgotPassword}
                  className="text-cell font-semibold text-ink hover:underline"
                >
                  Забыли пароль?
                </button>
              </div>

              <Button
                type="submit"
                fullWidth
                className="h-12 text-login-cta"
                disabled={isSubmitting}
              >
                Войти
              </Button>
            </form>

            <div className="my-6 flex items-center gap-3">
              <span className="h-px flex-1 bg-line" />
              <span className="text-micro text-faint">или</span>
              <span className="h-px flex-1 bg-line" />
            </div>

            <Button variant="secondary" fullWidth className="h-12" onClick={handleSsoClick}>
              <KeyRound aria-hidden size={16} strokeWidth={1.5} className="text-ink" />
              Войти через корпоративный SSO
            </Button>

            {publicCampaign ? (
              <div className="mt-6 rounded-control bg-surface-soft px-4 py-3">
                <p className="text-cell font-semibold text-ink">
                  Кампания {publicCampaign.year} · сбор пожеланий
                </p>
                <p className="mt-1 text-micro text-muted">
                  Приём до {formatDateRu(publicCampaign.intake_end_date)}
                </p>
              </div>
            ) : null}

            <p className="mt-6 text-center text-micro text-muted">
              Получили приглашение?{" "}
              <Link to="/register" className="font-semibold text-ink hover:underline">
                Зарегистрироваться
              </Link>
            </p>
            <p className="mt-2 text-center text-micro text-faint">
              Доступ выдаёт администратор. Если пароль утерян — обратитесь в поддержку.
            </p>
            <p className="mt-2 text-center text-micro text-faint">
              © {currentYear} Планирование отпусков
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
