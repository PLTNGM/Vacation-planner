# Спецификация модуля «Кампании планирования отпусков»

Документ фиксирует доменную модель, схему БД PostgreSQL, бизнес-правила жизненного цикла, интеграцию с проверками ТК РФ / ЛНД, REST API контракт (OpenAPI) и план последующего подключения клиентского интерфейса `web/` для **Кампаний планирования**.

Связанные документы:
- [GLOSSARY.md](../../GLOSSARY.md) — единый словарь доменных терминов (**Кампания планирования**, **Нарушение правил ТК РФ и ЛНД**, **Заявка на отпуск**, **Учётная запись**, **Системная роль**);
- [0007-planning-campaigns-lifecycle-and-rules.md](../adr/0007-planning-campaigns-lifecycle-and-rules.md) — ADR по модели `1 год = 1 кампания`, жизненному циклу, диагностическому применению правил и серверным агрегатам;
- [vacation-collisions-gantt-and-notifications.md](./vacation-collisions-gantt-and-notifications.md) — диагностика правил ТК РФ / ЛНД и анализ коллизий;
- [auth-and-accounts.md](./auth-and-accounts.md) — аутентификация и матрица RBAC (`admin ⊃ manager ⊃ employee`);
- [ui-system.md](./ui-system.md) — дизайн-система и паттерны экранов `web/`.

---

## 1. Границы задачи и этапность

### Этап 1 — Серверная реализация (в рамках #58)
- Таблицы БД `planning_campaigns` и `planning_campaign_events` + миграция Alembic (вместе с обновлением `TRUNCATE_TABLES_SQL` в `backend/tests/conftest.py` и `TRUNCATE_ALL_SQL` в `backend/src/seed.py` в первом тикете).
- Сервис и REST API `/api/v1/campaigns*` (публичная сводка, текущая активная кампания с прогрессом, CRUD черновиков и активных кампаний, предпросмотр готовности, публикация и завершение).
- Интеграция правил кампании (`min_continuous_days`, `max_periods`) в диагностический модуль `compliance.py`.
- Идемпотентное сидирование кампаний в `backend/src/seed.py` (и вывод счётчика в `backend/src/cli.py`).
- Полный набор интеграционных тестов в `backend/tests/planning_campaigns/` (+ обновление/дополнение тестов `compliance` и `seed`).

### Этап 2 — Интеграция в `web/` (отдельная задача #61, вне скоупа закрытия #58)
- В рамках #58 **файлы в `web/` не изменяются**.
- Готовый план подключения клиентских экранов, удаления хардкода и корректировки текстов без переделки вёрстки зафиксирован в [разделе 5](#5-план-последующей-интеграции-в-web).

### Расширение #141 — Рассылка напоминаний с антиспам-кулдауном
- Эндпоинт `POST /api/v1/campaigns/{campaign_id}/reminders`, колонка `planning_campaigns.last_reminder_at`, новый тип события `CampaignEventType.REMINDED` (`"reminded"`) с явным `CHECK`-ограничением `ck_planning_campaign_events_event_type_valid` и новый тип уведомления `WorkflowNotificationType.CAMPAIGN_REMINDER` (`"campaign_reminder"`).
- Минимальная синхронная правка строгих словарей подписей и маршрутизации ссылок в `web/` (`types.ts`, `unified.ts`, `unified.test.ts`, `status.ts`, `history.ts`, `CampaignHistoryCard.tsx`).

### Вне рамок этапов
- Блокировка создания/редактирования **Заявок на отпуск** (`POST`/`PATCH /api/v1/vacation-requests`) по статусу кампании, окну дат приёма или порогу `min_continuous_days` (см. [ADR 0007](../adr/0007-planning-campaigns-lifecycle-and-rules.md)).
- Смешивание организационных напоминаний с таблицей `collision_notifications` (напоминания идут только через `workflow_notifications`, см. [ADR 0012](../adr/0012-unified-notification-feed-and-workflow-notifications.md)).
- Выборочный состав **Контрольных групп** внутри кампании или несколько кампаний на один календарный год.

---

## 2. Схема базы данных (PostgreSQL + SQLAlchemy 2.0)

Существующие таблицы `accounts`, `employees`, `control_groups`, `roles`, `group_role_assignments`, `vacation_requests`, `calendar_years` **не изменяются**. Добавляются две таблицы.

### 2.1. Перечисления (`StrEnum`)

- `CampaignStatus` (`VARCHAR(20)`, `native_enum=False`, `name="campaign_status"`):
  - `DRAFT = "draft"` — «Черновик»;
  - `ACTIVE = "active"` — «Активна»;
  - `DONE = "done"` — «Завершена».
- `CampaignEventType` (`VARCHAR(20)`, `native_enum=False`, `name="campaign_event_type"`):
  - `CREATED = "created"` — черновик создан;
  - `UPDATED = "updated"` — параметры/даты изменены;
  - `PUBLISHED = "published"` — кампания опубликована (`draft -> active`);
  - `COMPLETED = "completed"` — кампания завершена (`active -> done`);
  - `REMINDED = "reminded"` — отправлены напоминания участникам кампании (`POST .../reminders`).
- В существующей таблице `workflow_notifications` (см. [ADR 0012](../adr/0012-unified-notification-feed-and-workflow-notifications.md)) расширяется `WorkflowNotificationType`:
  - `CAMPAIGN_REMINDER = "campaign_reminder"` — ручное напоминание администратора о заполнении графика отпусков (миграция обновляет `ck_workflow_notifications_type_valid`).

### 2.2. Таблица `planning_campaigns`

| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `id` | `INTEGER` | `PRIMARY KEY GENERATED ALWAYS AS IDENTITY` | Суррогатный первичный ключ |
| `year` | `SMALLINT` | `NOT NULL`, `CHECK (year BETWEEN 1900 AND 2100)` | Уникальный год планирования |
| `status` | `VARCHAR(20)` | `NOT NULL`, `DEFAULT 'draft'`, `CHECK (status IN ('draft', 'active', 'done'))` | Текущий статус кампании |
| `intake_start_date` | `DATE` | `NOT NULL` | Дата начала приёма заявок на отпуск |
| `intake_end_date` | `DATE` | `NOT NULL` | Дата окончания приёма заявок на отпуск |
| `approval_start_date` | `DATE` | `NOT NULL` | Дата начала согласования |
| `approval_end_date` | `DATE` | `NOT NULL` | Дата окончания согласования |
| `min_continuous_days` | `INTEGER` | `NOT NULL`, `DEFAULT 14`, `CHECK (min_continuous_days BETWEEN 1 AND 366)` | Минимальная длительность одной непрерывной части (в списываемых днях) |
| `max_periods` | `INTEGER` | `NOT NULL`, `DEFAULT 3`, `CHECK (max_periods BETWEEN 1 AND 50)` | Рекомендуемый максимум активных заявок сотрудника за год |
| `responsible_account_id` | `INTEGER` | `NOT NULL`, `REFERENCES accounts(id) ON DELETE RESTRICT` | Ответственный администратор |
| `published_at` | `TIMESTAMPTZ` | `NULL` | Момент публикации (`draft -> active`) |
| `completed_at` | `TIMESTAMPTZ` | `NULL` | Момент завершения (`active -> done`) |
| `last_reminder_at` | `TIMESTAMPTZ` | `NULL` | Момент последней массовой рассылки напоминаний (`POST .../reminders`); `next_reminder_at` не хранится и вычисляется как `last_reminder_at + 24 ч` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время создания |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время последнего изменения |

**Ограничения (`CHECK`) и индексы:**
- `ck_planning_campaigns_year_range`: `year BETWEEN 1900 AND 2100`.
- `ck_planning_campaigns_intake_order`: `intake_start_date <= intake_end_date`.
- `ck_planning_campaigns_approval_order`: `approval_start_date <= approval_end_date`.
- `ck_planning_campaigns_stages_order`: `approval_start_date >= intake_end_date`.
- `ck_planning_campaigns_approval_end_year`: `EXTRACT(YEAR FROM approval_end_date) <= year`.
- `ck_planning_campaigns_min_continuous_days`: `min_continuous_days BETWEEN 1 AND 366`.
- `ck_planning_campaigns_max_periods`: `max_periods BETWEEN 1 AND 50`.
- `ck_planning_campaigns_status_timestamps`:
  ```sql
  (status = 'draft' AND published_at IS NULL AND completed_at IS NULL)
  OR (status = 'active' AND published_at IS NOT NULL AND completed_at IS NULL)
  OR (status = 'done' AND published_at IS NOT NULL AND completed_at IS NOT NULL AND completed_at >= published_at)
  ```
- `uq_planning_campaigns_year`: `UNIQUE INDEX ON planning_campaigns (year)` — не более одной кампании на календарный год.
- `uq_planning_campaigns_single_active`: `UNIQUE INDEX ON planning_campaigns (status) WHERE status = 'active'` — гарантирует на уровне БД не более одной активной кампании одновременно.
- `ix_planning_campaigns_status_year`: `INDEX ON planning_campaigns (status, year DESC, id DESC)`.
- `ix_planning_campaigns_responsible_account_id`: `INDEX ON planning_campaigns (responsible_account_id)`.

### 2.3. Таблица `planning_campaign_events`

| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `id` | `INTEGER` | `PRIMARY KEY GENERATED ALWAYS AS IDENTITY` | Суррогатный первичный ключ |
| `campaign_id` | `INTEGER` | `NOT NULL`, `REFERENCES planning_campaigns(id) ON DELETE CASCADE` | Кампания (каскадно удаляется вместе с черновиком) |
| `event_type` | `VARCHAR(20)` | `NOT NULL`, `CHECK (event_type IN ('created', 'updated', 'published', 'completed', 'reminded'))` (`ck_planning_campaign_events_event_type_valid`) | Тип события (явный `CHECK`-констрейнт добавляется миграцией #141, ранее отсутствовал из-за `create_constraint=False` в SQLAlchemy) |
| `actor_account_id` | `INTEGER` | `NULL`, `REFERENCES accounts(id) ON DELETE SET NULL` | Автор действия (учётная запись) |
| `comment` | `VARCHAR(500)` | `NULL`, `CHECK (comment IS NULL OR btrim(comment) <> '')` | Опциональный комментарий (например, причина изменения активной кампании) |
| `changes` | `JSONB` | `NOT NULL`, `DEFAULT '{}'::jsonb` | Diff изменённых полей при `updated` (`{field: {old, new}}`) или счётчики при `reminded` (`{"reminded_count": int, "skipped_count": int}`) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Момент события |

**Индексы:**
- `ix_planning_campaign_events_campaign_created`: `INDEX ON planning_campaign_events (campaign_id, created_at DESC, id DESC)`.
- `ix_planning_campaign_events_actor_account_id`: `INDEX ON planning_campaign_events (actor_account_id)`.

---

## 3. Бизнес-правила и алгоритмы

### 3.1. Жизненный цикл и права на мутации

1. **Создание (`POST /api/v1/campaigns`)**:
   - Кампания всегда создаётся в статусе `draft`.
   - Если `responsible_account_id` не передан (или `None` при необязательном поле — либо подставляется автоматически по аналогии с `autofill_admin_actor_field`), используется `current_account.id`. Если передан явно — проверяется существование активной **Учётной записи** с `system_role = 'admin'` (иначе `422` по полю `responsible_account_id`).
   - В той же транзакции создаётся событие `created` в `planning_campaign_events` (`actor_account_id = current_account.id`).
   - Дубль по `year` → `409 Conflict`.

2. **Редактирование (`PATCH /api/v1/campaigns/{campaign_id}`)**:
   - `done`: редактирование запрещено → `409 Conflict` («Завершённая кампания доступна только для чтения»).
   - `draft`: можно изменять любые поля (`year`, даты этапов, `min_continuous_days`, `max_periods`, `responsible_account_id`). Подтверждение `confirm_active_edit` не требуется.
   - `active`:
     - изменение `year` (переданное значение отлично от текущего `campaign.year`) запрещено → `409 Conflict` («Нельзя изменить год планирования у опубликованной кампании»);
     - изменение любых полей (`intake_*`, `approval_*`, `min_continuous_days`, `max_periods`, `responsible_account_id`) допускается только при `confirm_active_edit = true` (если передано хотя бы одно изменяющее поле без `confirm_active_edit=true` → `409 Conflict`: «Для изменения активной кампании требуется подтверждение»).
   - **Порядок и валидация итогового состояния**:
     - Все явно переданные в `PATCH` обязательные поля проверяются через `ensure_patch_fields_not_null` (`422`).
     - После слияния сохранённых полей и патча повторно проверяются все правила дат:
       - `intake_start_date <= intake_end_date`;
       - `approval_start_date <= approval_end_date`;
       - `approval_start_date >= intake_end_date`;
       - `approval_end_date.year <= year`.
     - Если передан `responsible_account_id` и он изменился — проверяется, что это активная учётная запись с `system_role == 'admin'` (`422` при нарушении).
   - **Запись аудита (`updated`)**:
     - Вычисляется diff между старыми и новыми значениями полей (`year`, `intake_start_date`, `intake_end_date`, `approval_start_date`, `approval_end_date`, `min_continuous_days`, `max_periods`, `responsible_account_id`; даты сериализуются в ISO `YYYY-MM-DD`).
     - Если diff непустой (или передан непустой `comment` в статусе `active`) — добавляется запись `updated` в `planning_campaign_events` с `changes` и `comment`.

3. **Удаление (`DELETE /api/v1/campaigns/{campaign_id}`)**:
   - Удалить можно **только** кампанию в статусе `draft` (`204 No Content`, каскадное удаление `planning_campaign_events`).
   - Попытка удалить `active` или `done` кампанию → `409 Conflict` («Удалить можно только кампанию в статусе черновика»).

4. **Предпросмотр готовности (`GET /api/v1/campaigns/{campaign_id}/preview`)**:
   - Вычисляет актуальные срезы по системе на момент запроса:
     - `active_employees_total`: число записей `employees` с `is_active = true`;
     - `active_groups_total`: число записей `control_groups` с `is_active = true`;
     - `roles_count`: число уникальных `role_id` из `group_role_assignments`, где и сотрудник, и контрольная группа имеют `is_active = true`;
     - `unassigned_employees_count`: число активных сотрудников (`is_active = true`), не имеющих ни одной записи в `group_role_assignments` в активных контрольных группах;
     - `groups`: список активных **Контрольных групп** (сортировка `func.lower(name) ASC, id ASC`) с полями `id`, `name`, `active_members_count` (число уникальных активных сотрудников в группе), `roles_count` (число уникальных ролей у активных участников этой группы). Поле руководителя отсутствует.
     - `calendar_loaded` и `calendar_edition`: запись `CalendarYear` для `campaign.year` (если есть).
     - `other_active_campaign_year`: год другой кампании в статусе `active` (если есть и `other.id != campaign.id`).
   - Формирует:
     - `blocking_reasons`: причины, блокирующие публикацию (`status != 'draft'`, наличие `other_active_campaign_year`, `active_groups_total == 0`, `active_employees_total == 0`);
     - `can_publish = (len(blocking_reasons) == 0)`;
     - `warnings`: неблокирующие предупреждения (`calendar_not_loaded`, если нет `CalendarYear` для `campaign.year`; `unassigned_employees`, если `unassigned_employees_count > 0`).

5. **Публикация (`POST /api/v1/campaigns/{campaign_id}/publish`)**:
   - Блокирует строку кампании `FOR UPDATE`.
   - Проверяет:
     - `status == 'draft'` (иначе `409`);
     - нет другой кампании в статусе `active` (иначе `409`: «Уже существует активная кампания за {year} год. Завершите её перед публикацией новой»);
     - в системе есть хотя бы 1 активная контрольная группа и хотя бы 1 активный сотрудник (иначе `409`).
   - Отсутствие `CalendarYear` за `year` или наличие сотрудников вне контрольных групп **не блокируют** публикацию.
   - Переводит `status = 'active'`, `published_at = now()`, добавляет событие `published` в `planning_campaign_events`. Конкурентную публикацию защищает частичный уникальный индекс `uq_planning_campaigns_single_active` → `409 Conflict`.

6. **Завершение (`POST /api/v1/campaigns/{campaign_id}/complete`)**:
   - Блокирует строку кампании `FOR UPDATE`.
   - Проверяет `status == 'active'` (иначе `409`: «Завершить можно только активную кампанию»).
   - Переводит `status = 'done'`, `completed_at = now()`, добавляет событие `completed` в `planning_campaign_events`.

7. **Рассылка напоминаний (`POST /api/v1/campaigns/{campaign_id}/reminders`, #141)**:
   - Блокирует строку кампании `FOR UPDATE` (исключает двойную отправку при параллельных запросах или двойном клике).
   - Если кампания не найдена → `404 Not Found`; если `status != 'active'` → `409 Conflict`.
   - **Антиспам-кулдаун:** `REMINDER_COOLDOWN = timedelta(hours=24)` на кампанию (без жёсткого потолка общего числа рассылок на жизнь кампании).
     - Пусть `now = datetime.now(UTC)`. Если `campaign.last_reminder_at is not None` и `now < campaign.last_reminder_at + REMINDER_COOLDOWN`, возвращается `JSONResponse(status_code=429)` с телом `{"detail": "...", "next_reminder_at": next_reminder_at.isoformat()}` и заголовком `Retry-After` (целое число оставшихся секунд `>= 1`, округление вверх).
   - **Пересчёт получателей в момент отправки:**
     - Базовый набор: все активные **Сотрудники** (`employees.is_active = true`), у которых **нет** ни одной **Заявки на отпуск** со статусом `pending` или `approved`, период которой (`VacationRequestPeriod`) пересекает `[date(year, 1, 1), date(year, 12, 31)]`. Сотрудники со статусами `draft`, `revision`, `rejected`, `withdrawn`, `cancelled` считаются незавершившими планирование и напоминание получают (логика совпадает с подсчётом `N` в `web/src/features/dashboard/model/monitoring.ts`; намеренно отличается от `filled_employees_count`, который дополнительно учитывает `revision`).
     - Учитываются все системные роли (`employee`, `manager`, `admin`) при наличии связанной фактически активной **Учётной записи** (`is_account_effectively_active`).
     - В `skipped_count` включаются активные сотрудники из базового набора, которые:
       1. не имеют фактически активной учётной записи (отсутствует или отключена);
       2. уже получали `campaign_reminder` по этой кампании за последние 24 часа (`type = 'campaign_reminder'`, `created_at >= now - REMINDER_COOLDOWN`, `dedup_key LIKE f'campaign_reminder:{campaign.id}:%'`). Автоматическое напоминание `deadline_approaching` **не** считается поводом для пропуска.
   - **Нулевой результат (`reminded_count == 0`):** возвращается `409 Conflict` без обновления `last_reminder_at`, без запуска кулдауна, без записи `PlanningCampaignEvent` и без создания уведомлений.
   - **Атомарная отправка (`reminded_count > 0`):** в одной транзакции:
     1. создаётся `PlanningCampaignEvent` с `event_type = CampaignEventType.REMINDED`, `actor_account_id = current_account.id`, `changes = {"reminded_count": reminded_count, "skipped_count": skipped_count}` и выполняется `flush()` для получения `event.id`;
     2. через `emit_workflow_notifications` создаются записи `workflow_notifications` (`type = WorkflowNotificationType.CAMPAIGN_REMINDER`, `actor_account_id = current_account.id`, `link = "/dashboard"`, `dedup_key = f"campaign_reminder:{campaign.id}:{event.id}"`); маршрут `/dashboard` через `RoleDashboardPage` открывается без `Forbidden` для `employee`, `manager` и `admin` (в отличие от `/my-vacations`, закрытого `<RequireRole role="employee" exact>`);
     3. обновляется `campaign.last_reminder_at = now` и выполняется `commit()`;
     4. возвращается `200 OK` с `CampaignReminderResponse` (`next_reminder_at = now + REMINDER_COOLDOWN`).

### 3.2. Серверный расчёт прогресса кампании

Для отображения в `AdminSidebar`, списке `/api/v1/campaigns` и карточке `/api/v1/campaigns/current` вычисляются агрегаты без возврата персональных данных:
- `active_employees_total`: общее число активных сотрудников (`employees.is_active = true`).
- `active_groups_total`: общее число активных контрольных групп (`control_groups.is_active = true`).
- `filled_employees_count`: число уникальных активных сотрудников (`employees.is_active = true`), имеющих хотя бы одну **Заявку на отпуск** со статусом `pending`, `revision` или `approved`, период которой пересекается с годом кампании (`start_date <= date(year, 12, 31) AND end_date >= date(year, 1, 1)`).
- `progress_percent`: `round(filled_employees_count / active_employees_total * 100, 1)` при `active_employees_total > 0`, иначе `0.0`.
- В списочном запросе `GET /api/v1/campaigns` агрегаты считаются пакетно без N+1.

### 3.3. Интеграция с модулем диагностики ТК РФ / ЛНД (`compliance.py`)

В `backend/src/services/compliance.py` (`_evaluate_compliance_batch`) для переданного набора `unique_years` одним запросом загружаются записи `PlanningCampaign` по `PlanningCampaign.year.in_(unique_years)`:

1. **`tk_125_min_14_days`**:
   - Порог `required_min_days = campaign.min_continuous_days if campaign is not None else MIN_CONTINUOUS_VACATION_DAYS` (`14`).
   - Если `employee.annual_vacation_days < required_min_days` → `status = "not_applicable"`, `severity = "info"`.
   - Иначе ищется период со `start_date.year == year` и `vacation_days >= required_min_days`. В `details["required_min_days"]` возвращается фактический порог `required_min_days`, сообщение формулируется с его подстановкой (при `14` сохраняет прежний смысл).
2. **`max_vacation_periods`** (добавляется в `ComplianceRuleCode` и `checks` **только при наличии** записи `PlanningCampaign` за `target_year`, независимо от её статуса):
   - Анализируются периоды из текущей выборки (`statuses`, по умолчанию `pending` + `approved`), пересекающие `[target_year-01-01 .. target_year-12-31]` (включая виртуальную заявку в `preview-collisions` с учётом `exclude_request_ids`).
   - Пусть `actual_periods = len(periods)`.
   - Если `actual_periods <= campaign.max_periods` → `status = "ok"`, `severity = "warning"`.
   - Если `actual_periods > campaign.max_periods` → `status = "violation"`, `severity = "warning"`.
   - `details`: `{"max_periods": campaign.max_periods, "actual_periods": actual_periods, "request_ids": sorted(...)}` (+ `"includes_virtual_request": True`, если среди учтённых есть виртуальная заявка).
   - Если кампания за `target_year` **не создана**, в `checks` возвращаются прежние 4 проверки (`tk_125_min_14_days` с порогом `14`, `annual_quota_distribution`, `non_working_days_only`, `unverified_calendar_years`) для 100% обратной совместимости.

### 3.4. Сидирование (`backend/src/seed.py`)

Добавляется идемпотентная функция `_seed_campaigns(session, target_year, admin_account)` (вызывается после `_seed_accounts`, в качестве ответственного берётся учётная запись `admin@vacation.local`):
- Кампания `target_year - 1` в статусе `done`:
  - `intake`: `01.10.(target_year - 2) .. 31.10.(target_year - 2)`;
  - `approval`: `01.11.(target_year - 2) .. 15.11.(target_year - 2)`;
  - `min_continuous_days = 14`, `max_periods = 3`;
  - события: `created`, `published`, `completed`.
- Кампания `target_year` в статусе `active` (если в БД ещё нет кампании за `target_year` и нет другой `active` кампании):
  - `intake`: `01.10.(target_year - 1) .. 31.10.(target_year - 1)`;
  - `approval`: `01.11.(target_year - 1) .. 15.11.(target_year - 1)`;
  - `min_continuous_days = 14`, `max_periods = 3`;
  - события: `created`, `published`.
- Год `target_year + 1` оставляется свободным, чтобы сразу тестировать создание черновика.
- `TRUNCATE_ALL_SQL` в `seed.py` и `TRUNCATE_TABLES_SQL` в `tests/conftest.py` пополняются таблицами `planning_campaign_events, planning_campaigns`.
- В `SeedSummary` добавляется `campaigns_count: int`, а в `cli.py` (команда `seed`) выводится число кампаний.

---

## 4. REST API и OpenAPI-контракт

Базовый префикс: `/api/v1/campaigns`, тег OpenAPI: `campaigns`.

> **Важно по порядку маршрутов FastAPI:** статические пути `/public-current` и `/current` должны регистрироваться **до** динамического маршрута `/{campaign_id}`.

### 4.1. Сводная таблица эндпоинтов и прав доступа (RBAC)

| Метод и путь | Доступ | Назначение | Параметры / Тело | Коды ответов |
| --- | --- | --- | --- | --- |
| `GET /api/v1/campaigns/public-current` | Публичный (без токена) | Нечувствительные метаданные активной кампании для `/login` | — | `200` |
| `GET /api/v1/campaigns/current` | Любой авторизованный (`employee`+) | Текущая активная кампания с прогрессом для сайдбара | — | `200`, `401` |
| `GET /api/v1/campaigns` | Любой авторизованный (`employee`+) | Пагинированный список кампаний (`year DESC`) | Query: `status?`, `q?`, `limit` (`1..200`, def `50`), `offset` | `200`, `401`, `422` |
| `POST /api/v1/campaigns` | Только `admin` | Создание кампании в статусе `draft` | Body: `CampaignCreate` | `201`, `401`, `403`, `409`, `422` |
| `GET /api/v1/campaigns/{campaign_id}` | Любой авторизованный (`employee`+) | Детальная карточка кампании (с историей событий) | Path: `campaign_id` (`>= 1`) | `200`, `401`, `404`, `422` |
| `PATCH /api/v1/campaigns/{campaign_id}` | Только `admin` | Изменение полей кампании (`draft` или `active` с подтверждением) | Path: `campaign_id`; Body: `CampaignUpdate` | `200`, `401`, `403`, `404`, `409`, `422` |
| `DELETE /api/v1/campaigns/{campaign_id}` | Только `admin` | Физическое удаление кампании в статусе `draft` | Path: `campaign_id` | `204`, `401`, `403`, `404`, `409`, `422` |
| `GET /api/v1/campaigns/{campaign_id}/preview` | Только `admin` | Предпросмотр готовности к публикации (группы, календарь, предупреждения) | Path: `campaign_id` | `200`, `401`, `403`, `404`, `422` |
| `POST /api/v1/campaigns/{campaign_id}/publish` | Только `admin` | Публикация черновика (`draft -> active`) | Path: `campaign_id`; Body?: `CampaignLifecycleActionRequest` | `200`, `401`, `403`, `404`, `409`, `422` |
| `POST /api/v1/campaigns/{campaign_id}/complete` | Только `admin` | Завершение активной кампании (`active -> done`) | Path: `campaign_id`; Body?: `CampaignLifecycleActionRequest` | `200`, `401`, `403`, `404`, `409`, `422` |
| `POST /api/v1/campaigns/{campaign_id}/reminders` | Только `admin` | Рассылка напоминаний активным сотрудникам без `pending`/`approved` заявок за год кампании с кулдауном 24 ч (#141) | Path: `campaign_id` (тело пустое / `{}`) | `200`, `401`, `403`, `404`, `409`, `422`, `429` |

**Примечание по списку ответственных администраторов:** отдельный endpoint не требуется — клиент использует существующий `GET /api/v1/accounts?system_role=admin&is_active=true` (`AccountResponse` уже содержит `id`, `employee_id`, `employee_full_name`, `email`).

### 4.2. Основные Pydantic-схемы контракта

```text
CampaignStatus = Literal["draft", "active", "done"]
CampaignEventType = Literal["created", "updated", "published", "completed", "reminded"]

# --- Публичный и текущий эндпоинты ---

CampaignPublicResponse:
  id: int
  year: int
  status: Literal["active"]
  intake_start_date: date
  intake_end_date: date
  approval_start_date: date
  approval_end_date: date

CurrentPublicCampaignResponse:
  campaign: CampaignPublicResponse | None

CampaignCurrentResponse:
  id: int
  year: int
  status: Literal["active"]
  intake_start_date: date
  intake_end_date: date
  approval_start_date: date
  approval_end_date: date
  min_continuous_days: int
  max_periods: int
  active_employees_total: int
  active_groups_total: int
  filled_employees_count: int
  progress_percent: float

CurrentCampaignResponse:
  campaign: CampaignCurrentResponse | None

# --- Входные схемы ---

CampaignCreate:
  year: StrictInt                              # ge=1900, le=2100
  intake_start_date: date
  intake_end_date: date
  approval_start_date: date
  approval_end_date: date
  min_continuous_days: StrictInt = 14          # ge=1, le=366
  max_periods: StrictInt = 3                   # ge=1, le=50
  responsible_account_id: StrictInt | None = None  # ge=1; если не задан — текущий admin

CampaignUpdate:
  year: StrictInt | None = None                # запрещён при изменении в статусе active
  intake_start_date: date | None = None
  intake_end_date: date | None = None
  approval_start_date: date | None = None
  approval_end_date: date | None = None
  min_continuous_days: StrictInt | None = None
  max_periods: StrictInt | None = None
  responsible_account_id: StrictInt | None = None
  confirm_active_edit: bool = False
  comment: str | None = None                   # strip, empty -> None, max_length=500

CampaignLifecycleActionRequest:
  comment: str | None = None                   # strip, empty -> None, max_length=500

# --- Основные ответы ---

CampaignEventResponse:
  id: int
  event_type: CampaignEventType
  actor_account_id: int | None
  actor_display_name: str | None               # ФИО связанного сотрудника или email учётной записи
  comment: str | None
  changes: dict[str, Any]                        # {"field": {"old": ..., "new": ...}} для updated или {"reminded_count": int, "skipped_count": int} для reminded
  created_at: datetime

CampaignResponse:
  id: int
  year: int
  status: CampaignStatus
  intake_start_date: date
  intake_end_date: date
  approval_start_date: date
  approval_end_date: date
  min_continuous_days: int
  max_periods: int
  responsible_account_id: int
  responsible_display_name: str                # ФИО связанного сотрудника или email учётной записи
  active_employees_total: int
  active_groups_total: int
  filled_employees_count: int
  progress_percent: float
  published_at: datetime | None
  completed_at: datetime | None
  last_reminder_at: datetime | None            # момент последней рассылки напоминаний
  next_reminder_at: datetime | None            # расчётный: last_reminder_at + 24 ч (не обнуляется после истечения); null, если рассылок ещё не было
  created_at: datetime
  updated_at: datetime

# CampaignCurrentResponse (/api/v1/campaigns/current) полями last_reminder_at / next_reminder_at не расширяется.

CampaignReminderResponse:
  campaign_id: int
  reminded_count: int
  skipped_count: int
  last_reminder_at: datetime
  next_reminder_at: datetime

# Ответ 429 Too Many Requests (JSONResponse + заголовок Retry-After: <секунды >= 1>):
# { "detail": "...", "next_reminder_at": "<ISO-8601 UTC>" }

CampaignDetailResponse(CampaignResponse):
  events: list[CampaignEventResponse]          # сортировка created_at DESC, id DESC

CampaignListResponse:
  items: list[CampaignResponse]
  total: int
  limit: int
  offset: int

# --- Предпросмотр ---

CampaignPreviewGroupItem:
  id: int
  name: str
  active_members_count: int
  roles_count: int

CampaignPreviewWarningCode = Literal["calendar_not_loaded", "unassigned_employees"]

CampaignPreviewWarning:
  code: CampaignPreviewWarningCode
  message: str
  count: int | None = None

CampaignPreviewResponse:
  campaign: CampaignDetailResponse
  active_employees_total: int
  active_groups_total: int
  roles_count: int
  unassigned_employees_count: int
  calendar_loaded: bool
  calendar_edition: CalendarYearMetaResponse | None
  groups: list[CampaignPreviewGroupItem]
  other_active_campaign_year: int | None
  can_publish: bool
  blocking_reasons: list[str]
  warnings: list[CampaignPreviewWarning]
```

**Примечание по приватности для `GET /api/v1/campaigns` и `GET /api/v1/campaigns/{id}`:** если в запросе к общему списку/карточке от `employee`/`manager` не нужно раскрывать `email` тех-админа в `responsible_display_name` / `actor_display_name`, для учётной записи без `employee_id` можно отображать `email` только для `admin`, а для `employee`/`manager` — `"Администратор системы"` (единый безопасный вариант без раскрытия служебных email).

---

## 5. План последующей интеграции в `web/`

Этот раздел служит готовым техническим заданием для отдельной подзадачи по `web/` (без переделки визуального дизайна и вёрстки):

1. **API-слой и сущность `web/src/entities/campaign/`**:
   - Добавить эндпоинты в `web/src/shared/api/endpoints.ts`:
     - `campaigns.publicCurrent` (`/campaigns/public-current`);
     - `campaigns.current` (`/campaigns/current`);
     - `campaigns.list` (`/campaigns`);
     - `campaigns.detail(id)` (`/campaigns/${id}`);
     - `campaigns.preview(id)` (`/campaigns/${id}/preview`);
     - `campaigns.publish(id)` (`/campaigns/${id}/publish`);
     - `campaigns.complete(id)` (`/campaigns/${id}/complete`).
   - В `web/src/shared/api/client.ts` добавить `endpoints.campaigns.publicCurrent` в `PUBLIC_AUTH_PATHS`, чтобы на `/login` не отправлялся протухший Bearer-токен.
   - Описать TS-типы ответов/запросов в `web/src/shared/api/types.ts` и статус-маппинг в `web/src/entities/campaign/model/status.ts` (`draft | active | done` — согласно таблице `4.1` в [ui-system.md](./ui-system.md)).
   - Реализовать API-функции и TanStack Query хуки (`usePublicCurrentCampaignQuery`, `useCurrentCampaignQuery`, `useAllCampaignsQuery`, `useCampaignQuery`, `useCampaignPreviewQuery`, мутации `create/update/delete/publish/complete` с инвалидацией `['campaigns']` и `['compliance']`).

2. **Удаление хардкода в общих виджетах и провайдерах**:
   - **`YearProvider` (`web/src/app/providers/YearProvider.tsx`)**: запрашивает `useCurrentCampaignQuery` и `useAllCampaignsQuery`; стартовый `selectedYear` инициализирует годом активной кампании (при отсутствии — `currentYear`); объединяет годы кампаний с годами календаря в `availableYears`.
   - **`AdminSidebar` (`web/src/widgets/admin-sidebar/AdminSidebar.tsx`)**: `CampaignCard` получает реальные данные из `useCurrentCampaignQuery` (год, статус, дедлайн приёма `intake_end_date`, `filled_employees_count` из `active_employees_total`, `progress_percent`, оставшиеся дни до `intake_end_date` по календарной дате без UTC-сдвига). Если активной кампании нет — рендерит нейтральное состояние «Активная кампания не запущена» (для `admin` — кнопка/ссылка перехода в `/admin/campaigns`).
   - **`LoginPage` (`web/src/pages/login/LoginPage.tsx`)**: нижняя правая плашка заполняется из `usePublicCurrentCampaignQuery`; если `campaign === null` (или пока данные не загружены) — плашка скрывается.
   - **`AdminDashboardPage` и `CampaignsSideCard` (`web/src/pages/admin/AdminDashboardPage.tsx`, `web/src/features/dashboard/ui/CampaignsSideCard.tsx`)**:
     - заменяем статические сроки `до 31 октября / до 15 ноября` и синтетический список 3 годов на реальные кампании из `useAllCampaignsQuery` и сроки кампании для `selectedYear` (либо сообщение «Кампания на {selectedYear} год не создана»);
     - клик по кампании в `CampaignsSideCard` вызывает `setSelectedYear(campaign.year)`;
     - кнопку «Напомнить N сотрудникам» в `CampaignsSideCard` скрываем (убираем фейковое действие).

3. **Маршруты и страницы раздела `/admin/campaigns*` (`web/src/app/router/routes.tsx`, `web/src/pages/campaigns/*`, `web/src/features/campaigns/*`)**:
   - Маршруты (по [web/structure.md](../../web/structure.md)):
     - `/admin/campaigns` (`CampaignsPage`) — список кампаний, KPI-плитки считаются из переданного списка из API (исправить баг в `CampaignsListCard.tsx`, читавший `defaultCampaigns`), поиск по году, фильтр по статусу, меню `⋮` (`Открыть`, `Предпросмотр`, `Опубликовать` для `draft`, `Завершить` для `active`, `Удалить` с `ConfirmModal` для `draft`).
     - `/admin/campaigns/new` (`CampaignCreatePage`) — форма создания нового черновика; список администраторов подгружается из `GET /api/v1/accounts?system_role=admin&is_active=true` (по умолчанию текущая учётная запись), вместо статического `ADMIN_OPTIONS`.
     - `/admin/campaigns/:campaignId` (`CampaignEditPage` или переиспользуемая `CampaignCreatePage` с режимами `create | edit`) — просмотр и редактирование существующей кампании:
       - в `draft`: редактирование всех полей, «Сохранить», «Предпросмотр», «Опубликовать», «Удалить черновик» (`ConfirmModal`);
       - в `active`: поле `year` заблокировано (`disabled`), при сохранении изменений открывается модалка подтверждения (с опциональным полем комментария причины, `confirm_active_edit: true`), доступна кнопка «Завершить кампанию» (`ConfirmModal`);
       - в `done`: поля в режиме только для чтения;
       - блок `CampaignHistoryCard` отображает реальный список `campaign.events` (с автором, датой и списком изменённых полей).
     - `/admin/campaigns/:campaignId/preview` (`CampaignPreviewPage`) — работает по `GET /api/v1/campaigns/{id}/preview`:
       - в `CampaignPreviewMainCard` **убираем колонку «Руководитель»** (остаются `Группа`, `Сотрудников`, `Ролей`, `Статус`);
       - показываем реальные предупреждения (`warnings`) и блокирующие причины (`blocking_reasons`);
       - кнопка «Назад к настройкам» ведёт на `/admin/campaigns/:campaignId`;
       - кнопка публикации активна только при `can_publish === true` и вызывает `POST /api/v1/campaigns/{id}/publish`.
   - **Корректировка текстов в `CampaignFormCard.tsx`**:
     - Блок «Минимальная непрерывная часть» и «Максимум заявок за год» подписываются как **диагностические правила ТК РФ и ЛНД** (предупреждение без блокировки отправки заявки).
     - Нижний дисклеймер заменяется на: «Коллизии по ролям вычисляются системой и блокируют согласование; правила минимальной части и числа заявок выводятся как диагностические предупреждения».
   - Полное удаление статических мок-массивов (`defaultCampaigns`, `defaultCampaignDraft`, `defaultCampaignPreview`, `defaultCampaignPreviewGroups`) из `web/src/features/campaigns/model/campaign-data.ts`.

### 5.1. Синхронная правка словарей подписей и ссылок для #141
Так как `web/` использует строгие словари `Record<..., string>` и проверяет длину `NOTIFICATION_TYPE_META` тестом, при реализации #141 синхронно обновить:
- `web/src/shared/api/types.ts` — добавить `"campaign_reminder"` в `UnifiedNotificationType` и `"reminded"` в `CampaignEventType`;
- `web/src/entities/notification/model/unified.ts` и `unified.test.ts` — запись `campaign_reminder` («Напоминание по кампании», `roles: ["employee", "manager", "admin"]`), явная ветка `"/dashboard"` в `fallbackLinkForType` и `resolveNotificationLinkForRole`, обновление теста длины (`16 -> 17`);
- `web/src/entities/campaign/model/status.ts` — подпись `"reminded"` в `CAMPAIGN_EVENT_TYPE_LABELS`;
- `web/src/features/audit-history/model/history.ts` — значение `"reminded"` в `HistoryEventType` и `HISTORY_EVENT_TYPE_LABELS`;
- `web/src/features/campaigns/ui/CampaignHistoryCard.tsx` — вывод `reminded_count` и `skipped_count` вместо `old → new`.

---

## 6. Требования к тестированию бэкенда (Этап 1)

Тесты размещаются в `backend/tests/planning_campaigns/` (с обязательным `__init__.py`), поверх тестовой PostgreSQL и `AsyncClient`, без моков БД/сервисов.

Обязательные сценарии покрытия:
1. **RBAC и доступность эндпоинтов:**
   - `GET /public-current` работает без токена и отдаёт только нечувствительные поля (либо `{"campaign": null}`);
   - `GET /current`, `GET /campaigns`, `GET /campaigns/{id}` доступны `employee`, `manager`, `admin` (`401` без токена);
   - `POST`, `PATCH`, `DELETE`, `GET /{id}/preview`, `POST /{id}/publish`, `POST /{id}/complete` возвращают `403` для `employee` и `manager`, `401` без токена.
2. **CRUD и валидация:**
   - создание черновика, автоподстановка `responsible_account_id` из текущего админа, запрет неактивного/не-`admin` ответственного (`422`), конфликт дубля года (`409`);
   - валидация дат (`intake_end < intake_start`, `approval_end < approval_start`, `approval_start < intake_end`, `approval_end.year > year` → `422`);
   - поиск по году `q`, фильтр `status`, пагинация `limit`/`offset`, порядок `year DESC`.
3. **Жизненный цикл, редактирование и удаление:**
   - удаление (`DELETE`) работает для `draft` (включая каскадное удаление событий) и возвращает `409` для `active` / `done`;
   - предпросмотр `/preview`: расчёт групп, активных участников, ролей, `unassigned_employees_count`, `calendar_loaded`, `blocking_reasons` (нет групп / нет сотрудников / другая `active` кампания);
   - публикация `/publish`: успешный переход `draft -> active`, запрет второй `active` кампании (`409`), запрет без активных групп/сотрудников (`409`), успешная публикация даже без загруженного календаря года и при наличии сотрудников вне групп;
   - редактирование `active`: запрет смены `year` (`409`), требование `confirm_active_edit=true` (`409` без него), запись события `updated` с точным `changes` diff и `comment`;
   - завершение `/complete`: `active -> done`, отказ редактирования `done` (`409`), публикация новой кампании после завершения старой;
   - расчёт прогресса (`filled_employees_count`, `progress_percent`) по активным сотрудникам с `pending`/`approved` заявками, пересекающими год (исключая `rejected`/`cancelled` и архивных сотрудников).
4. **Интеграция в `compliance` (`test_compliance.py`) и `seed.py` (`test_seed.py`):**
   - без заведённой кампании `compliance` возвращает прежние 4 проверки с порогом `14`;
   - при заведённой кампании на год `tk_125_min_14_days` учитывает кастомный `min_continuous_days` (включая `not_applicable`, если `annual_vacation_days < min_continuous_days`) и добавляется 5-я проверка `max_vacation_periods` (в т.ч. в `preview-collisions` и `gantt`);
   - `seed_database` идемпотентно создаёт кампании `done` (`year - 1`) и `active` (`year`).
5. **Рассылка напоминаний (`POST /api/v1/campaigns/{campaign_id}/reminders`, #141):**
   - успешная отправка (`200`), создание уведомлений `campaign_reminder` с `link = "/dashboard"` и `dedup_key = "campaign_reminder:{campaign_id}:{event_id}"` (включая `manager`/`admin` со связанным активным `Employee`);
   - пересчёт получателей: `draft`/`revision` получают напоминание, `pending`/`approved` по пересечению периодов с годом кампании пропускаются;
   - `skipped_count` учитывает сотрудников без активной УЗ и уже получивших `campaign_reminder` по кампании за последние 24 ч; автоматический `deadline_approaching` не пропускает получателя;
   - `reminded_count == 0` → `409 Conflict` без обновления `last_reminder_at`, без кулдауна и без события `reminded`;
   - кулдаун `429 Too Many Requests` с top-level `detail`, `next_reminder_at` и заголовком `Retry-After`; повторный запрос после 24 ч проходит успешно с новым `event.id` в `dedup_key`;
   - неактивная кампания (`draft`/`done`) → `409`, несуществующая → `404`, `employee`/`manager` → `403`, без токена → `401`;
   - двойной параллельный запрос → ровно один `200` и один `429`;
   - `last_reminder_at` / `next_reminder_at` присутствуют в `CampaignResponse` (не обнуляются после истечения кулдауна) и не добавляются в `CampaignCurrentResponse`; событие `reminded` попадает в `planning_campaign_events` и `GET /api/v1/audit/protocol?scope=campaign`.
6. **Общая проверка:** `make check` (`ruff check`, `ruff format --check`, `mypy src tests`, `pytest`) проходит без ошибок и предупреждений.
