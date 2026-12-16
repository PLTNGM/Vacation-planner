# web/ — клиентское приложение `Vacation-planner`

React-приложение для планирования, согласования и визуализации графиков отпусков.
Каркас инициализирован по [`structure.md`](./structure.md), дизайн-токены — по
[`docs/specs/ui-system.md`](../docs/specs/ui-system.md) и макету
`D:\FigCraft\FigCraft\main.figcraft`.

## Стек

| Слой | Решение |
| --- | --- |
| Сборка | Vite 5 |
| UI | React 19, только функциональные компоненты |
| Язык | TypeScript, `strict: true`, alias `@/ → src/` |
| Стили | Tailwind CSS 3 + CSS-переменные (`src/app/styles/tokens.css`) |
| Роутинг | React Router (data router) |
| Серверное состояние | TanStack Query |
| Формы | React Hook Form + Zod |
| Тесты | Vitest + Testing Library (`jsdom`) |
| Линтеры | ESLint (flat config), Prettier |

## Запуск

```bash
cd web
cp .env.example .env        # Windows: copy .env.example .env
npm install
npm run dev                 # http://localhost:5173
```

Dev-сервер проксирует `/api` на `http://localhost:8000`, поэтому backend запускается
из корня репозитория (`make backend-dev`).

## Скрипты

| Скрипт | Действие |
| --- | --- |
| `npm run dev` | dev-сервер Vite |
| `npm run build` | типы (`tsc -b`) + production-сборка |
| `npm run preview` | предпросмотр сборки |
| `npm run lint` | ESLint по `src/` и конфигам |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest (однократный прогон) |
| `npm run test:watch` | Vitest в watch-режиме |
| `npm run format` | Prettier |

Из корня репозитория: `make web-check` (lint + typecheck + test), входит в `make check`.

## Что уже работает

- Каркас `app/`: провайдеры (Auth, Query, Toast), роутер, guard-ы ролей.
- Оболочка `widgets`: тёмная шапка с жёлтой линией, сайдбар с карточкой кампании, сетка контента.
- Страницы: вход (RHF + Zod, демо-учётка администратора), мониторинг кампании (KPI + таблица
  групп из мока), кампании (A8: список с поиском, форма создания с правилами и предпросмотром,
  отдельный экран предпросмотра и публикация с подтверждением), список и карточка контрольной
  группы (A5: сводка, матрица «Роль → сотрудники», участники, модалка добавления с проверкой
  дубля), список сотрудников с поиском и сводкой, карточка нового сотрудника (A2: основные
  данные, нормы отпуска, контрольные группы, остаток и учётная запись), предпросмотр импорта
  сотрудников (A3: шаги файл → проверка → импорт, строки с ошибками, режим и итог), справочники
  (A4: вкладки роли/подразделения/должности, список и панель редактирования), заглушки остальных
  админских маршрутов, 403/404.
- `shared/`: API-клиент с разбором ошибок FastAPI, календарные даты без часовых поясов,
  утилиты, конфиг навигации и иерархии ролей.
- `shared/ui`: Button, Input, Select, SearchInput, Card, StatusChip, CountBadge, KpiTile,
  Table, Switch, RadioGroup, EmptyState, Skeleton, Icon — по токенам `ui-system.md`.
- Тесты: `date`, `format`, `Button`; настроен `renderWithProviders`.

## Что появится дальше

- `entities/*`, `features/*`, `widgets/*` для сценариев A2–A11, C1–C6, R1–R8.
- MSW-моки (`src/mocks/`) вместо `src/mocks/dashboard.ts` до готовности эндпоинтов.
- Полный набор компонентов дизайн-системы (Menu, Modal, Tabs, Calendar, Toast как UI-кит и др.).
- E2E (Playwright) в `e2e/`.

## Правила

- Только именованные экспорты, один компонент — один файл.
- Никаких «магических» цветов и отступов: только токены/классы Tailwind.
- Сетевые вызовы — только через `shared/api`; компоненты не знают про `fetch`.
- Даты — строки `YYYY-MM-DD` и `shared/lib/date.ts`, без `new Date("YYYY-MM-DD")`.
- Перед коммитом: `make web-check` из корня.
