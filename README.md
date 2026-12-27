# Система планирования отпусков (`Vacation-planner`)

Веб-сервис для планирования, согласования и визуализации графиков отпусков сотрудников компании с учётом пересечений по контрольным группам и ролям взаимозаменяемости.

## Возможности

- **Сотрудники и оргструктура:** карточки сотрудников, подразделения, должности, роли в команде, табельные номера, балансы отпусков и корректировки; массовый импорт сотрудников из Excel/CSV с предпросмотром и протоколом.
- **Контрольные группы (`M:N`):** сотрудник может входить в несколько групп одновременно; внутри группы назначаются роли, от которых зависит цвет полос на диаграмме Ганта и расчёт коллизий.
- **Кампании планирования:** черновик с правилами и сроками, предпросмотр состава, публикация, приём пожеланий, согласование и завершение; история изменений кампании.
- **Заявки на отпуск:** расчёт дней по производственному календарю, черновики, отправка, согласование, возврат на доработку, отклонение, отзыв и отмена; резервирование и списание баланса, переписка по заявке.
- **Производственный календарь:** загрузка XML (формат xmlcalendar.ru), ручные дни-исключения, экспорт XML, сохранение статистики последнего импорта.
- **Графики отпусков (диаграмма Ганта):** отдельный экран `/admin/graphics`, группировка по контрольным группам, масштабы «Год / Квартал / Месяц», цвет полос по ролям, коллизии и «нет дублёра», поиск и фильтры, сворачивание групп, виртуализация 200+ сотрудников, действия по периодам и коллизиям.
- **Отчёты и выгрузка в Excel:** шаблон 1С: ЗУП 3.1 (плоский лист «График отпусков» из 14 колонок + лист «Сводка» и сверка формата) и печатная форма Т-7, предпросмотр, серверный журнал выгрузок.
- **Доступы, уведомления и аудит:** системные роли `admin / manager / employee`, область ответственности руководителя, приглашения, уведомления и история действий.

## Стек технологий

- **Backend (`backend/`):** Python 3.12+, FastAPI, асинхронный SQLAlchemy (`asyncpg`), Alembic, PostgreSQL 16, Pydantic Settings, `uv`, `ruff`, `mypy` (`strict`), `pytest`, `openpyxl`.
- **Frontend (`web/`):** Vite 5, React 19, TypeScript (`strict: true`), Tailwind CSS 3, React Router, TanStack Query, React Hook Form + Zod, `eslint`, `vitest` + Testing Library.
- **Инфраструктура:** Docker Compose (PostgreSQL), `Makefile` для единых команд запуска и проверки.

## Структура монорепозитория

```text
Vacation-planner/
├── backend/                # Серверная часть (FastAPI, SQLAlchemy, Alembic)
│   ├── alembic/            # Асинхронные миграции БД
│   ├── src/                # Приложение (routers, services, models, schemas)
│   └── tests/              # Тесты pytest, сгруппированные по фичам
├── web/                    # SPA-клиент
│   ├── src/app/            # Провайдеры, роутер, guards, токены стилей
│   ├── src/pages/          # Страницы маршрутов
│   ├── src/widgets/        # Шапка, сайдбар, оболочка приложения
│   ├── src/features/       # Фичи: Гант, отчёты, импорт, календарь и др.
│   ├── src/entities/       # Сущности и запросы к API
│   ├── src/shared/         # API-клиент, UI-кит, утилиты, права
│   ├── scenario.md         # Пользовательские сценарии
│   ├── structure.md        # Структура клиента и правила вёрстки
│   └── README.md           # Документация по фронтенду
├── docs/specs/             # Спецификации backend- и web-контрактов
├── docker-compose.yml      # Локальный PostgreSQL
├── Makefile                # Команды запуска и проверки
├── AGENTS.md               # Правила для ИИ-агентов и разработчиков
└── README.md
```

## Быстрый старт

Требования: Docker Desktop, Python 3.12+ и `uv`, Node.js 20+ и `npm`.

1. **PostgreSQL:**

```bash
make up
```

2. **Backend** (из корня репозитория):

```bash
cd backend && cp .env.example .env && uv sync
cd ..
make migrate
make seed
make backend-dev
```

Для полного сброса демо-данных используйте `make seed-reset`.

3. **Frontend** (в отдельном терминале):

```bash
cd web
cp .env.example .env      # Windows: copy .env.example .env
npm install
npm run dev
```

После запуска доступны:

| Что | Адрес |
| --- | --- |
| Веб-интерфейс | http://localhost:5173 |
| API | http://localhost:8000 |
| Swagger / OpenAPI | http://localhost:8000/docs |
| Проверка сервиса | http://localhost:8000/health |
| Проверка БД | http://localhost:8000/health/db |

Dev-сервер фронтенда проксирует `/api` на `http://localhost:8000`.

### Тестовые учётные записи (`make seed`)

| Роль | E-mail | Пароль |
| --- | --- | --- |
| Администратор | `admin@vacation.local` | `Admin123!` |
| Руководитель | `manager@vacation.local` | `Manager123!` |
| Сотрудник | `employee@vacation.local` | `Employee123!` |

## Команды

| Команда | Назначение |
| --- | --- |
| `make up` / `make down` | Запустить / остановить PostgreSQL в Docker |
| `make migrate` | Применить миграции Alembic |
| `make seed` / `make seed-reset` | Заполнить демо-данными / пересоздать с нуля |
| `make backend-dev` | Запустить FastAPI с hot-reload на `:8000` |
| `make backend-check` | `ruff`, `ruff format --check`, `mypy`, `pytest` |
| `make web-install` | Установить зависимости фронтенда |
| `make web-dev` | Запустить Vite на `:5173` |
| `make web-check` | `eslint`, `tsc --noEmit`, `vitest` |
| `make check` | Полная проверка backend и frontend |

Production-сборка фронтенда:

```bash
cd web && npm run build
```

## Документация

- [`docs/specs/`](./docs/specs) — спецификации доменной логики, API и требований к backend;
- [`docs/specs/web-backend-requirements.md`](./docs/specs/web-backend-requirements.md) — ожидания фронтенда к API;
- [`docs/specs/ui-system.md`](./docs/specs/ui-system.md) — дизайн-токены и правила интерфейса;
- [`web/scenario.md`](./web/scenario.md) — пользовательские сценарии A/C/R;
- [`web/structure.md`](./web/structure.md) — структура фронтенда и особенности реализации;
- [`web/README.md`](./web/README.md) — запуск, скрипты и правила фронтенда;
- [`AGENTS.md`](./AGENTS.md) — технический паспорт и правила разработки.
