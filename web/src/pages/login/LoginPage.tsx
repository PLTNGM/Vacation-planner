import { zodResolver } from "@hookform/resolvers/zod";
import { Check, KeyRound, Lock, Mail } from "lucide-react";
import { useForm } from "react-hook-form";
import { useLocation, useNavigate } from "react-router-dom";
import { z } from "zod";

import { useAuth } from "@/app/providers/useAuth";
import { useToast } from "@/app/providers/useToast";
import { mockCampaign } from "@/mocks/dashboard";
import { Button, Input } from "@/shared/ui";

const loginSchema = z.object({
  email: z.string().min(1, "Укажите рабочий e-mail").email("Неверный формат e-mail"),
  password: z.string().min(1, "Введите пароль"),
});

type LoginValues = z.infer<typeof loginSchema>;

const features = [
  "Контрольные группы и роли",
  "Визуализация планирования",
  "Выгрузка в утверждённом формате",
] as const;

export function LoginPage() {
  const { signIn } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/admin";

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "y.votinov@company.ru", password: "" },
  });

  const onSubmit = (_values: LoginValues) => {
    // Backend авторизации пока нет: вход выполняется демонстрационной учётной записью.
    signIn({ id: "u-1", name: "Ярослав Вотинов", role: "admin" });
    notify({ title: "Вы вошли как администратор", tone: "success" });
    navigate(from, { replace: true });
  };

  return (
    <div className="min-h-screen bg-page">
      <div className="h-1 w-full bg-accent" />

      <div className="grid min-h-[calc(100vh-4px)] lg:grid-cols-[minmax(0,880px)_1fr]">
        <section className="relative hidden flex-col justify-between bg-ink px-16 py-14 lg:flex">
          <div className="flex items-center gap-4">
            <span className="flex h-14 w-14 items-center justify-center rounded-card bg-accent">
              <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden>
                <g stroke="#151515" strokeWidth="3" strokeLinecap="round">
                  <path d="M10 23 24 9" />
                  <path d="M15 23 27 11" />
                  <path d="M6 21 16 11" />
                </g>
              </svg>
            </span>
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
                Кампания {mockCampaign.year} · сбор пожеланий
              </p>
              <p className="text-micro text-onDark-muted">
                Приём до {mockCampaign.intakeUntil} · {mockCampaign.total} сотрудников
              </p>
            </div>
          </div>
        </section>

        <section className="flex items-center justify-center px-6 py-12">
          <div className="w-full max-w-[560px] rounded-card bg-surface p-8">
            <h1 className="text-h1 font-bold text-ink">Вход в систему</h1>
            <p className="mt-2 text-caption text-muted">Корпоративная учётная запись</p>

            <form className="mt-8 flex flex-col gap-5" onSubmit={handleSubmit(onSubmit)} noValidate>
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
                  />
                  Запомнить меня
                </label>
                <a href="#" className="text-cell font-semibold text-ink hover:underline">
                  Забыли пароль?
                </a>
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

            <Button variant="secondary" fullWidth className="h-12">
              <KeyRound aria-hidden size={16} strokeWidth={1.5} className="text-ink" />
              Войти через корпоративный SSO
            </Button>

            <div className="mt-6 rounded-control bg-surface-soft px-4 py-3">
              <p className="text-cell font-semibold text-ink">
                Кампания {mockCampaign.year} · сбор пожеланий
              </p>
              <p className="mt-1 text-micro text-muted">
                Приём до {mockCampaign.intakeUntil} {mockCampaign.year - 1}
              </p>
            </div>

            <p className="mt-6 text-center text-micro text-faint">
              Доступ выдаёт администратор. Если пароль утерян — обратитесь в поддержку.
            </p>
            <p className="mt-2 text-center text-micro text-faint">
              © {mockCampaign.year} Планирование отпусков
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
