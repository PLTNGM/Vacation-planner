# Структура фронтенда `web/`

Документ описывает целевую структуру файлов и каталогов клиентского приложения `Vacation-planner`.
Основа — карта экранов из [`scenario.md`](./scenario.md) (Приложение А).

> **Статус:** структура целевая. Сейчас в `web/` лежат только документы (`scenario.md`, `structure.md`).
> Каркас приложения (Vite, React, TypeScript, Tailwind) будет инициализирован отдельной задачей.

## 1. Стек и принципы

| Раздел | Решение |
| --- | --- |
| Сборка | Vite |
| UI | React 19, только функциональные компоненты и хуки |
| Язык | TypeScript, `strict: true`; файлы компонентов — `.tsx`, остальное — `.ts` |
| Стили | Tailwind CSS; дизайн-токены из макета в Figma |
| Роутинг | React Router (data router) |
| Серверное состояние | TanStack Query |
| Формы и валидация | React Hook Form + Zod |
| Тесты | Vitest + Testing Library, `jsdom` |
| Линтеры | ESLint (+ `typescript-eslint`), Prettier |

Дополнительные правила:

- **Только именованные экспорты** (`export function EmployeeCard() {}`), `default` не используем.
- Один компонент — один файл; вспомогательные подкомпоненты живут рядом в той же папке.
- Никаких «магических» цветов и отступов: только Tailwind-классы и токены.
- Все сетевые вызовы — через `shared/api`, компоненты не знают про `fetch`.
- Язык интерфейса — русский; тексты собираются в `model/messages.ts` слайса, когда их становится больше трёх.

## 2. Принятые решения (по итогам аудита сценариев)

Эти правила зафиксированы в `scenario.md` и определяют структуру кода:

1. **Роль в команде** — свойство участия в контрольной группе, а не сотрудника. В списках и в мониторинге роль не показывается; она нужна только для цвета полос на диаграмме Ганта.
2. **Проектов и сервисов нет** — контрольная группа и есть контур. У группы есть название, статус и ответственный руководитель.
3. **Правила делятся на жёсткие и мягкие.** Жёсткие проверяет система (14 дней непрерывно, норма дней, число периодов) и блокирует отправку. Пересечения и доступность по ролям система не считает — их видит руководитель на Ганте.
4. **Напоминаний и e-mail-уведомлений нет** — только уведомления в интерфейсе.
5. **Экрана «Проверки» и счётчика нарушений нет.**
6. **Системные роли вложены:** администратор ⊃ руководитель ⊃ сотрудник. Выбора роли при входе нет.
7. **Черновики коллег не видны**; остальные периоды видны всем участникам группы.
8. **Гант один** для сотрудника и руководителя: группы идут подряд, вертикальный скролл.
9. **Нормы отпуска:** основной (28), дополнительный (8/16/24), за НРД; остаток прошлых лет — одно число, может быть дробным.

## 3. Дерево каталогов

```text
web/
├── index.html                  # HTML-точка входа, <div id="root">
├── package.json                # зависимости и скрипты (dev, build, lint, test)
├── package-lock.json
├── tsconfig.json               # строгий TS, path alias @/ → src/
├── tsconfig.node.json          # типы для vite.config.ts
├── vite.config.ts              # плагины, alias, прокси /api на backend
├── vitest.config.ts            # окружение jsdom, setup-файл
├── eslint.config.js
├── tailwind.config.ts          # токены палитры и типографики из Figma
├── postcss.config.js
├── .env.example                # VITE_API_BASE_URL и прочие переменные
├── README.md                   # как запустить web-приложение
├── public/
│   ├── favicon.svg
│   └── fonts/                  # локальные шрифты (Inter), если не CDN
├── src/
│   ├── main.tsx                # createRoot + AppProviders + RouterProvider
│   ├── app/                    # инициализация приложения, провайдеры, роутинг
│   │   ├── App.tsx
│   │   ├── providers/
│   │   │   ├── AppProviders.tsx
│   │   │   ├── QueryProvider.tsx
│   │   │   ├── AuthProvider.tsx
│   │   │   └── ToastProvider.tsx
│   │   ├── router/
│   │   │   ├── router.tsx
│   │   │   ├── routes.tsx
│   │   │   └── guards/
│   │   │       ├── RequireAuth.tsx
│   │   │       └── RequireRole.tsx
│   │   └── styles/
│   │       ├── index.css       # @tailwind base/components/utilities
│   │       └── tokens.css      # CSS-переменные палитры
│   ├── pages/                  # экраны = маршруты (см. раздел 6)
│   ├── widgets/                # крупные самостоятельные блоки экрана
│   ├── features/               # действия пользователя (кнопки, формы, сценарии)
│   ├── entities/               # доменные сущности: типы, api, отображение
│   ├── shared/                 # переиспользуемая «бездоменная» база
│   ├── mocks/                  # MSW-моки для разработки без backend
│   └── testing/                # renderWithProviders, фабрики данных
└── e2e/                        # сквозные тесты (появятся позже)
```

## 4. Слои и правила импорта

Слои упорядочены сверху вниз. **Импорт разрешён только вниз**, «вверх» и между соседями одного слоя — нельзя.

```text
pages      →  widgets  →  features  →  entities  →  shared
```

| Слой | Что содержит | Чего не содержит |
| --- | --- | --- |
| `pages` | композиция экрана, роутинг, загрузка данных страницы | бизнес-логику и вёрстку крупных блоков |
| `widgets` | законченный блок интерфейса (шапка, сайдбар, Гант, таблица мониторинга) | сетевые вызовы конкретных эндпоинтов |
| `features` | одно действие пользователя: «отправить заявку», «согласовать», «выгрузить» | вёрстку целых страниц |
| `entities` | доменная модель: типы, статусы, `api`, карточка/бейдж сущности | знание о других сущностях |
| `shared` | дизайн-система, API-клиент, утилиты, конфиг | доменную логику |

Слайс внутри слоя имеет единый публичный API — `index.ts`:

```text
features/request-approve/
├── api/approveRequests.ts
├── model/useApproveRequests.ts
├── ui/ApproveSelectedButton.tsx
└── index.ts        # export { ApproveSelectedButton } from "./ui/ApproveSelectedButton"
```

Импортировать «внутренности» слайса напрямую (`features/request-approve/ui/...`) нельзя — только через `index.ts`.

## 5. Слои детально

### 5.1. `shared/`

```text
shared/
├── api/
│   ├── client.ts           # fetch-обёртка: baseUrl, JSON, ошибки, AbortSignal
│   ├── endpoints.ts        # константы путей (/api/v1/calendar, ...)
│   ├── errors.ts           # ApiError, разбор 4xx/5xx и detail от FastAPI
│   └── types.ts            # общие типы ответов (пагинация, Problem Details)
├── ui/                     # дизайн-система, по папке на компонент
│   ├── Button/Button.tsx
│   ├── Input/Input.tsx
│   ├── Select/Select.tsx
│   ├── Modal/Modal.tsx
│   ├── Table/Table.tsx
│   ├── Tabs/Tabs.tsx
│   ├── Badge/Badge.tsx
│   ├── Card/Card.tsx
│   ├── ProgressBar/ProgressBar.tsx
│   ├── SegmentedControl/SegmentedControl.tsx
│   ├── Pagination/Pagination.tsx
│   ├── Tooltip/Tooltip.tsx
│   ├── EmptyState/EmptyState.tsx
│   ├── ErrorState/ErrorState.tsx
│   ├── Skeleton/Skeleton.tsx
│   ├── Toast/Toast.tsx
│   ├── Icon/Icon.tsx
│   └── index.ts
├── lib/
│   ├── date.ts             # календарные даты без сдвига часового пояса
│   ├── format.ts           # числа, дни, диапазоны дат
│   ├── calendar.ts         # месячная сетка, рабочие/праздничные дни
│   ├── vacation.ts         # общий остаток отпуска, разбивка по нормам
│   ├── cn.ts               # склейка Tailwind-классов
│   └── guard.ts            # assertNever, type guards
├── hooks/
│   ├── useDebounce.ts
│   ├── usePagination.ts
│   ├── useMediaQuery.ts
│   └── useToast.ts
├── config/
│   ├── env.ts              # чтение и валидация import.meta.env
│   ├── navigation.ts       # пункты сайдбара и их роли
│   └── permissions.ts      # иерархия ролей: admin ⊃ manager ⊃ employee
└── assets/
    ├── icons/
    └── logo.svg
```

### 5.2. `entities/`

```text
entities/
├── employee/
│   ├── api/employeeApi.ts
│   ├── model/types.ts           # Employee: нормы, остаток прошлых лет (number)
│   ├── model/queries.ts         # useEmployees, useEmployee
│   ├── model/balances.ts        # расчёт общего остатка и остатка после плана
│   ├── ui/EmployeeAvatar.tsx
│   └── index.ts
├── campaign/                    # CampaignStatus: draft | collecting | review | closed
├── control-group/               # группа, ответственный руководитель, состав
│   ├── model/membership.ts      # сотрудник + роль в группе (M:N)
│   └── ui/GroupManagerBadge.tsx
├── vacation-request/            # RequestStatus: draft | pending | revision | approved
├── vacation-period/
├── calendar-day/                # DayType: holiday | day_off | shortened | working_day
├── holiday/
├── team-role/                   # справочник ролей: название + цвет для Ганта
├── user/                        # учётная запись и системная роль
└── notification/
```

`entities/vacation-request/model/status.ts` — единый источник истины по статусам: `const`, union-тип, подписи и цвета бейджей. Дублировать строки статусов по компонентам запрещено.

### 5.3. `features/`

| Слайс | Сценарий | Что делает |
| --- | --- | --- |
| `auth/` | A1, C1, R1 | вход и выход; роль определяется учётной записью |
| `campaign-select/` | A1 | переключение активной кампании |
| `employee-create/` | A2 | создание и редактирование сотрудника |
| `employee-import/` | A3 | загрузка файла и разбор ошибок импорта |
| `group-membership/` | A5 | добавление участника в группу с ролью |
| `calendar-day-edit/` | A7 | правка дня-исключения |
| `calendar-import/` | A6 | импорт XML производственного календаря |
| `campaign-publish/` | A8 | открытие и закрытие кампании |
| `period-add/` | C2 | добавление периода отпуска |
| `period-remove/` | C2 | удаление периода |
| `vacation-submit/` | C3 | отправка заявки руководителю |
| `vacation-withdraw/` | C3 | отзыв заявки |
| `request-approve/` | R5 | массовое согласование выбранных заявок |
| `request-return/` | R6 | возврат на доработку с причиной |
| `export-to-excel/` | A10, R7 | формирование выгрузки |
| `notification-read/` | C6 | отметка уведомлений прочитанными |

### 5.4. `widgets/`

| Виджет | Где используется |
| --- | --- |
| `app-shell/` | общий каркас: градиентная шапка, сайдбар, контентная область |
| `app-header/` | заголовок, кампания, профиль, колокольчик |
| `admin-sidebar/` | навигация администратора |
| `campaign-switcher/` | список кампаний и текущая кампания (левая карточка дашборда) |
| `campaign-summary/` | прогресс, разбивка по статусам, дедлайн |
| `monitoring-kpi/` | KPI-карточки дашборда (без нарушений) |
| `monitoring-table/` | сотрудники: ФИО, группа, прогресс, статус, пагинация |
| `vacation-gantt/` | Гант: группы подряд, шкала месяцев, легенда ролей |
| `period-editor/` | список периодов и календарь выбора |
| `vacation-calculator/` | сводка: длительность, списываемые дни, исключения |
| `import-wizard/` | пошаговый импорт (сотрудники, календарь) |
| `notifications-panel/` | выпадающий список уведомлений |
| `audit-timeline/` | история изменений заявки/кампании |

## 6. Страницы и маршруты

| Маршрут | Компонент | Экран из `scenario.md` | Роли |
| --- | --- | --- | --- |
| `/login` | `LoginPage` | Вход в систему | все |
| `/admin` | `AdminDashboardPage` | Дашборд администратора | админ |
| `/admin/employees` | `EmployeeListPage` | Сотрудники: список | админ |
| `/admin/employees/:id` | `EmployeeDetailsPage` | Сотрудник: карточка | админ |
| `/admin/employees/import` | `EmployeeImportPage` | Импорт сотрудников | админ |
| `/admin/dictionaries` | `DictionariesPage` | Справочники | админ |
| `/admin/groups` | `GroupListPage` | Контрольные группы | админ |
| `/admin/groups/:id` | `GroupDetailsPage` | Карточка группы | админ |
| `/admin/calendar` | `CalendarYearPage` | Производственный календарь | админ |
| `/admin/calendar/holidays` | `HolidaysPage` | Праздники | админ |
| `/admin/campaigns` | `CampaignListPage` | Кампании | админ |
| `/admin/campaigns/:id` | `CampaignDetailsPage` | Карточка кампании | админ |
| `/admin/campaigns/:id/monitoring` | `CampaignMonitoringPage` | Мониторинг кампании | админ |
| `/admin/reports` | `ReportsPage` | Отчёты и выгрузка в Excel | админ, руководитель |
| `/admin/access` | `AccessPage` | Пользователи и доступы | админ |
| `/admin/history` | `HistoryPage` | История и аудит | админ |
| `/my` | `MyVacationsPage` | Мои отпуска: список заявок | сотрудник |
| `/my/requests/:id/edit` | `VacationRequestEditorPage` | Редактор периодов и калькулятор | сотрудник |
| `/schedule` | `SchedulePage` | График отпусков (Гант) | сотрудник, руководитель |
| `/review` | `ReviewListPage` | Согласование заявок | руководитель |
| `/review/:id` | `ReviewDetailsPage` | Заявка на согласовании | руководитель |
| `/notifications` | `NotificationsPage` | Уведомления | все |
| `*` | `NotFoundPage` | — | — |

Страницы — «тонкие»: получают данные через `entities/*/model/queries.ts`, собирают виджеты и фичи, не содержат собственной бизнес-логики.

## 7. Именование

| Что | Правило | Пример |
| --- | --- | --- |
| Компонент | `PascalCase.tsx`, имя = имя файла | `MonitoringTable.tsx` |
| Хук | `usePascalCase.ts` | `useCampaignProgress.ts` |
| Утилита | `camelCase.ts` | `formatDateRange.ts` |
| Тип / интерфейс | `PascalCase`, без префикса `I` | `VacationRequest` |
| Константы-статусы | `camelCase`-объект + union-тип | `requestStatus`, `RequestStatus` |
| Тест | рядом с кодом, `*.test.tsx` | `MonitoringTable.test.tsx` |
| Папка компонента | `PascalCase`, внутри `Component.tsx` + `Component.test.tsx` | `ui/Button/Button.tsx` |
| Папка слайса | `kebab-case` | `request-approve/` |
| CSS-переменная | `--color-*`, `--radius-*` | `--color-ink` |

## 8. Взаимодействие с backend

Базовый URL — `VITE_API_BASE_URL` (по умолчанию `/api/v1`; в dev проксируется на `http://localhost:8000`).

Уже реализованные эндпоинты:

| Метод и путь | Где используется |
| --- | --- |
| `POST /vacations/calculate` | `vacation-calculator`, `period-add` |
| `GET /calendar` | `calendar-day`, `calendar-year` |
| `GET /calendar/days/{day_date}` | `calendar-day` |
| `POST/PATCH/DELETE /calendar/days/...` | `calendar-day-edit` |
| `POST /calendar/import` | `calendar-import` |
| `GET/POST/PATCH/DELETE /calendar/holidays` | `holiday` |
| `DELETE /calendar/years/{year}` | `CalendarYearPage` |

Остальные модули (сотрудники, группы, кампании, заявки, согласование, отчёты) фронтенд ожидает по контрактам из `scenario.md`; до их появления работаем через `mocks/` (MSW).

Правила:

- Типы ответов описываем вручную в `entities/*/model/types.ts`, пока нет генерации из OpenAPI.
- Ошибки `422` от FastAPI показываем у полей формы, `4xx/5xx` — через `ErrorState` или тост.
- Даты передаём строками `YYYY-MM-DD` и парсим как календарные, без `new Date("...")` со сдвигом пояса.
- Остаток дней отпуска прошлых лет — `number` (может быть дробным), не приводим к целому.
- Роль сотрудника в API приходит только вместе с участием в контрольной группе.

## 9. Тесты

```text
src/entities/employee/model/balances.test.ts
src/entities/employee/ui/EmployeeAvatar.test.tsx
src/features/period-add/model/usePeriodAdd.test.ts
src/widgets/monitoring-table/ui/MonitoringTable.test.tsx
src/testing/renderWithProviders.tsx
src/testing/factories/employee.ts
```

- Юнит-тесты — на утилиты (`shared/lib`), расчёты и хуки.
- Компонентные — на формы, таблицу мониторинга, калькулятор.
- Сквозные (Playwright) — позже, в `e2e/`.

## 10. Скрипты и проверки

`web/package.json`:

| Скрипт | Действие |
| --- | --- |
| `npm run dev` | dev-сервер Vite |
| `npm run build` | `tsc -b && vite build` |
| `npm run preview` | предпросмотр сборки |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest (однократный прогон) |
| `npm run test:watch` | Vitest в watch-режиме |

В корневой `Makefile` появится цель `web-check` (lint + typecheck + test), которую вызывает `make check` — сейчас она упомянута, но ещё не определена.

## 11. Соглашения по коду

1. Никаких `any`; для внешних данных — `unknown` и валидация Zod.
2. Компонент не длиннее ~150 строк; иначе выносим подкомпоненты.
3. Условные классы — только через `cn()`.
4. Доступность: у интерактивных элементов роль и подпись, фокус видим, модалки закрываются по `Esc`.
5. Пустые состояния и ошибки — обязательны для каждого списка (см. `scenario.md`, 7.2).
6. Списки 200+ строк — виртуализация или постраничная загрузка (см. `scenario.md`, 7.3).
7. Все действия, меняющие статус, подтверждаются и попадают в историю.
8. Мягкие правила (пересечения, доступность по ролям) не блокируют отправку — интерфейс только показывает их на Ганте.
