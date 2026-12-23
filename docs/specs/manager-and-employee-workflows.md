# Спецификация сценариев руководителя и сотрудника (#90 и #99)

Единый технический контракт серверной части и план поэтапного подключения `web/` для закрытия issues [#90](https://github.com/PLTNGM/Vacation-planner/issues/90) (сценарии руководителя R1–R7, #89) и [#99](https://github.com/PLTNGM/Vacation-planner/issues/99) (сценарии сотрудника C1–C6). Заменяет временные mock/`localStorage`-слои, добавленные в PR #92 и PR #101.

Связанные документы:
- [GLOSSARY.md](../../GLOSSARY.md) — **Заявка на отпуск**, **Резерв отпускных дней**, **Область ответственности**, **Уведомление о коллизии**, **Событийное уведомление**;
- [ADR 0010](../adr/0010-multi-period-vacation-requests-and-lifecycle.md) — multi-period заявки, 7 статусов, резерв `pending | revision`, блокирующая валидация на `submit` и `request_messages` (пересматривает часть [ADR 0003](../adr/0003-vacation-balance-ledger-and-request-lifecycle.md) и [ADR 0007](../adr/0007-planning-campaigns-lifecycle-and-rules.md));
- [ADR 0011](../adr/0011-enforced-responsibility-scope-and-employee-privacy.md) — принудительный `responsibility_scope` и приватность `employee` (пересматривает глобальность `manager` из [ADR 0006](../adr/0006-accounts-rbac-and-jwt-auth.md));
- [ADR 0012](../adr/0012-unified-notification-feed-and-workflow-notifications.md) — `workflow_notifications` и `/notifications/feed` с составным ID (расширяет [ADR 0004](../adr/0004-collision-analysis-gantt-and-notification-lifecycle.md) и [ADR 0007](../adr/0007-planning-campaigns-lifecycle-and-rules.md));
- [ADR 0013](../adr/0013-audit-protocol-and-server-side-export-journal.md) — трёхтабличный протокол аудита и серверный журнал выгрузок Excel;
- [ADR 0005](../adr/0005-excel-1c-export-and-employee-hr-fields.md) — формат плоской выгрузки Excel 1С (`1 строка = 1 период`) и отказ от `manager_id` на `employees`.

---

## 1. Границы скоупа

### Входит в #90 + #99
1. Серверная фильтрация по существующему `accounts.responsibility_scope` (`none | all | department | groups`) и приватность данных для `employee`.
2. Двухуровневая модель заявок (`vacation_requests` + `vacation_request_periods`), канонический 7-статусный жизненный цикл, миграция существующих записей `1 → 1+1`, блокирующая проверка правил кампании на `submit` сотрудника.
3. Лента переписки по заявке (`request_messages`) с выравниванием лимита комментариев до `800` символов.
4. История заявок (`vacation_request_events`), история контрольных групп (`control_group_events`), единый протокол `GET /api/v1/audit/protocol` и серверный журнал выгрузок Excel (`export_journal`).
5. Таблица `workflow_notifications`, объединённая лента `GET /api/v1/notifications/feed` поверх `collision_notifications` и `workflow_notifications`, ленивый `deadline_approaching`.
6. Поэтапное удаление временных mock-слоёв в `web/`.

### Явно вне скоупа
- Отдельные поля/бакеты для дополнительного отпуска (`8/16/24`) и НРД на `employees` (сохраняется единый `annual_vacation_days`).
- Отдельная таблица участия **Сотрудников** в **Кампании планирования** (все активные сотрудники участвуют в кампании года).
- Добавление `manager_id` в `employees` или `control_groups`.
- Частичное согласование отдельных периодов внутри одной заявки (`approved` для одного периода и `revision` для другого).
- Открытый клиентский `POST /api/v1/reports/export-journal` и хранение бинарных `.xlsx`-файлов на диске/в БД/S3.
- Фоновый планировщик (Celery/cron) для напоминаний о дедлайнах.

---

## 2. Область ответственности (`responsibility_scope`) и приватность

Используются существующие колонки и CHECK-ограничения таблиц `accounts` и `account_invites` (`responsibility_scope`, `scope_department_id`, `account_scope_groups`). В `get_current_account` (`backend/src/auth.py`) добавляется `selectinload(Account.scope_groups)`. Общая логика выносится в единый сервисный модуль (например, `backend/src/services/scope.py`).

### 2.1. Правила доступа по системной роли

| Роль / scope | Разрешённые подразделения и сотрудники | Контрольные группы |
| --- | --- | --- |
| `admin` (`all`) | Вся компания | Все группы |
| `manager` (`all`) | Вся компания | Все группы |
| `manager` (`groups`) | Сотрудники, состоящие хотя бы в одной группе из `scope_group_ids` (если список пуст — пустые выборки; прямое обращение по чужому ID → `403`, в UI — сообщение «Обратитесь к администратору») | Только группы из `scope_group_ids` |
| `manager` (`department`) | Сотрудники `scope_department_id` и всех его дочерних подразделений (рекурсивный CTE по `departments.parent_id` с **`UNION`**, не `UNION ALL`) | Группы, в которых есть хотя бы один сотрудник из этого дерева подразделений |
| `employee` (`none`) | В `GET /api/v1/employees` — своя полная карточка + усечённые профили коллег из своих контрольных групп; заявки — строго свои | Только группы, в которых сотрудник состоит |

> [!NOTE]
> Защита от циклов при записи `departments.parent_id` уже реализована в `validate_department_parent` (`backend/src/services/departments.py`). Использование `UNION` в CTE чтения гарантирует завершение запроса даже при повреждённых данных в БД.

### 2.2. Кросс-отдельные группы при `scope = department`
- **Гант и анализ коллизий (`GET /api/v1/control-groups/{id}/gantt`, `/collisions`)**: сотрудники из других подразделений внутри такой группы возвращаются как **read-only контекст** для расчёта реальных пересечений (ФИО, роль, полосы `pending | approved`; без `email`, `tab_number`, баланса и перехода к чужой заявке).
- **Списки, экспорт, аудит и мутации**: `GET /api/v1/employees`, `GET /api/v1/vacation-requests`, `GET /api/v1/audit/protocol`, `GET /api/v1/reports/vacation-schedule.xlsx` и все мутирующие эндпоинты заявок (`approve`, `reject`, `return`, `cancel`, `messages`) ограничиваются **строго сотрудниками дерева `scope_department_id`**; прямое обращение к заявке/сотруднику вне дерева → `403`.

### 2.3. Приватность и усечённая проекция для `employee`
- `GET /api/v1/employees`: для собственной карточки возвращаются все поля; для коллег по своим группам — усечённая проекция (`id`, `last_name`, `first_name`, `middle_name`, `full_name`, `department`, `position`, `is_active`) **без** `email`, `tab_number`, `annual_vacation_days`.
- `GET /api/v1/control-groups`: только группы, в которых состоит текущий сотрудник (`403` при запросе чужой группы).
- `GET /api/v1/control-groups/{id}/gantt`:
  - чужая группа → `403`;
  - своя группа → свои периоды во **всех** статусах (включая `draft`, `revision`, `withdrawn`, `rejected`, `cancelled`), периоды коллег — **только** `pending | approved` (без `draft`, `revision` и терминальных статусов), `collisions: []`, `compliance` возвращается только для самого сотрудника (у коллег `null`/отсутствует).
- **Черновики (`draft`)**: скрыты от коллег и от `manager` (как в списках/Ганте, так и в сообщениях/аудите). Прямое обращение `manager` к чужому `draft` → `403`.

### 2.4. Ответственные руководители (диалог отправки C3 и адресация уведомлений)
Поскольку `manager_id` отсутствует на `employees`/`control_groups`, список ответственных определяется динамически из активных учётных записей `system_role = 'manager'`, чей scope покрывает сотрудника/группу, по приоритету:
1. `scope = 'groups'` (группа входит в `scope_group_ids`);
2. `scope = 'department'` (подразделение сотрудника входит в дерево `scope_department_id`);
3. `scope = 'all'`.

Если ни один активный `manager` не покрывает контур, используется **фоллбэк на все активные `admin`-учётные записи** (как для отображения в диалоге отправки C3, так и для маршрутизации `workflow_notifications`).

---

## 3. Multi-period заявки, жизненный цикл и резерв баланса

### 3.1. Перечисление `VacationRequestStatus` (`VARCHAR(20)`, `native_enum=False`)
Канонический набор (7 статусов, без `on_check`, `on_revision` и `archive`):
- `draft` — черновик;
- `pending` — на согласовании;
- `revision` — возвращена на доработку;
- `approved` — согласована;
- `rejected` — отклонена;
- `withdrawn` — отозвана сотрудником до принятия решения;
- `cancelled` — отменена руководителем/администратором или автоматически при архивации сотрудника.

Архивность года определяется фильтром по году и статусом кампании `done`, а не статусом заявки.

### 3.2. Схема БД (`vacation_requests` + `vacation_request_periods`)

#### Таблица `vacation_requests` (шапка заявки-пакета)
| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `id` | `INTEGER` | `PK GENERATED ALWAYS AS IDENTITY` | ID заявки |
| `employee_id` | `INTEGER` | `NOT NULL FK employees(id) ON DELETE RESTRICT` | Владелец заявки |
| `planning_year` | `SMALLINT` | `NOT NULL CHECK (planning_year BETWEEN 1900 AND 2100)` | Год планирования заявки |
| `status` | `VARCHAR(20)` | `NOT NULL DEFAULT 'draft'`, CHECK по 7 статусам | Единый статус всей заявки |
| `total_calendar_days` | `INTEGER` | `NOT NULL CHECK (>= 1)` | Сумма `calendar_days` периодов |
| `total_vacation_days` | `INTEGER` | `NOT NULL CHECK (>= 1)` | Сумма `vacation_days` периодов |
| `total_excluded_holidays` | `INTEGER` | `NOT NULL CHECK (>= 0)` | Сумма `excluded_holidays` периодов |
| `unverified_years` | `INTEGER[]` | `NOT NULL DEFAULT '{}'` | Объединение неподтверждённых лет периодов |
| `comment` | `VARCHAR(800)` | `NULL`, `CHECK (btrim(comment) <> '')` | Комментарий сотрудника |
| `submitted_at` | `TIMESTAMPTZ` | `NULL` | Момент последней отправки (или первичной, см. историю) |
| `reviewer_id` | `INTEGER` | `NULL FK employees(id) ON DELETE RESTRICT`, `<> employee_id` | Проверяющий |
| `reviewed_at` | `TIMESTAMPTZ` | `NULL` | Момент решения |
| `decision_comment` | `VARCHAR(800)` | `NULL`, `CHECK (btrim(decision_comment) <> '')` | Комментарий/обоснование решения |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Метки времени |

Индексы: `(employee_id, planning_year, status)`, `(status, planning_year, id)`, `(reviewer_id)`.

#### Таблица `vacation_request_periods` (отдельные периоды)
| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `id` | `INTEGER` | `PK GENERATED ALWAYS AS IDENTITY` | ID периода |
| `request_id` | `INTEGER` | `NOT NULL FK vacation_requests(id) ON DELETE CASCADE` | Ссылка на заявку |
| `start_date` | `DATE` | `NOT NULL` | Дата начала (в `planning_year`) |
| `end_date` | `DATE` | `NOT NULL CHECK (end_date >= start_date)` | Дата окончания (допускается переход дек→янв) |
| `calendar_days` | `INTEGER` | `NOT NULL CHECK (>= 1)` | Снэпшот календарных дней |
| `vacation_days` | `INTEGER` | `NOT NULL CHECK (>= 1)` | Снэпшот списываемых дней |
| `excluded_holidays` | `INTEGER` | `NOT NULL CHECK (>= 0)` | Снэпшот исключённых праздников |
| `unverified_years` | `INTEGER[]` | `NOT NULL DEFAULT '{}'` | Неподтверждённые годы периода |
| `needs_revision` | `BOOLEAN` | `NOT NULL DEFAULT false` | Флаг замечания при `return` |
| `revision_note` | `VARCHAR(800)` | `NULL`, `CHECK (btrim(revision_note) <> '')` | Текст замечания к периоду |
| `sort_order` | `SMALLINT` | `NOT NULL DEFAULT 0` | Порядок отображения (`start_date ASC, id ASC`) |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Метки времени |

Индексы: `(request_id, start_date, id)`, `(start_date, end_date)`.

> [!NOTE]
> В `vacation_request_periods` нет собственного статуса согласования — он хранится только на `vacation_requests`. Для переходов `revision` используются `needs_revision` и `revision_note`.

### 3.3. Миграция существующих данных (`1 → 1+1`)
1. Добавить `planning_year`, `submitted_at`, `total_calendar_days`, `total_vacation_days`, `total_excluded_holidays`, расширить `comment`/`decision_comment` до `VARCHAR(800)`, расширить CHECK на 7 статусов.
2. Создать `vacation_request_periods`.
3. Для каждой существующей строки `vacation_requests`:
   - заполнить `planning_year = EXTRACT(YEAR FROM start_date)`, `total_* = old *`, `submitted_at = created_at` (для всех текущих строк, т.к. `draft` не было);
   - вставить 1 строку в `vacation_request_periods` с теми же `start_date`, `end_date`, `calendar_days`, `vacation_days`, `excluded_holidays`, `unverified_years`, `needs_revision = false`, `sort_order = 0`.
4. `vacation_requests.id`, `status` и `vacation_balance_entries.vacation_request_id` сохраняются без изменений.
5. Удалить старые плоские колонки дат/снэпшота из `vacation_requests` (после переноса данных).

### 3.4. Резерв баланса и сериализация
Все мутации баланса и заявок одного сотрудника сериализуются через `SELECT ... FROM employees WHERE id = :id FOR UPDATE` (при `approve` сохраняется существующий порядок блокировок групп `FOR SHARE` и участников `FOR UPDATE` по `id ASC`).

Динамический резерв вычисляется по двум статусам:
```text
reserved_days = SUM(total_vacation_days)
                WHERE employee_id = :employee_id
                  AND status IN ('pending', 'revision')

available_balance = total_balance - reserved_days
```

**Защита от задвоения собственного резерва** при редактировании (`PATCH` в `revision`) и отправке (`submit` из `draft` или `revision`):
```text
other_reserved = SUM(total_vacation_days)
                 WHERE employee_id = :employee_id
                   AND status IN ('pending', 'revision')
                   AND id <> :current_request_id

available_balance_after = total_balance - other_reserved - new_total_vacation_days
```
Требуется `available_balance_after >= 0`.

### 3.5. Матрица переходов жизненного цикла

| Переход | Эндпоинт | Кто | Баланс / резерв | Проверки и побочные эффекты |
| --- | --- | --- | --- | --- |
| `∅ → draft` | `POST /api/v1/vacation-requests` | `employee` (себе), `manager` (в scope), `admin` | Без резерва | `periods[]` (`min_length=1`), без самопересечений внутри заявки, все `start_date.year == planning_year`; событие `created` |
| `draft → draft` | `PATCH /api/v1/vacation-requests/{id}` | Владелец, `manager` (нет, черновик скрыт), `admin` | Без резерва | Upsert/diff по `period.id` (см. п. 3.6); пересчёт снэпшота и `total_*`; событие `period_changed` |
| `draft → ∅` | `DELETE /api/v1/vacation-requests/{id}` | Владелец, `admin` | Без резерва | Физическое удаление черновика (`CASCADE` на периоды/сообщения/события) |
| `revision → revision` | `PATCH /api/v1/vacation-requests/{id}` | Владелец, `manager` (в scope), `admin` | Удерживает резерв | Upsert/diff по `period.id`; **сразу** проверяет `available_balance_after >= 0` (без задвоения себя) и отсутствие пересечений с другими `pending \| revision \| approved`; событие `period_changed` |
| `draft \| revision → pending` | `POST /api/v1/vacation-requests/{id}/submit` | Владелец, `manager` (в scope), `admin` | Создаёт / сохраняет резерв | `available_balance_after >= 0`, пересечения, правила кампании для `employee` (п. 3.7); при `revision → pending` **сбрасываются `needs_revision = false` и `revision_note = NULL`** у всех периодов; `submitted_at = now()`; события `submitted`/`resubmitted`; уведомления `request_submitted`/`employee_reply` |
| `pending \| approved → revision` | `POST /api/v1/vacation-requests/{id}/return` | `manager` (в scope), `admin` | `pending` сохраняет резерв; `approved` пишет `vacation_refund` на `total_vacation_days` и переводит дни в резерв `revision` | Обязательны `reason`, `period_ids[]` (непустой, без дублей, все принадлежат заявке — иначе `422`), `comment` обязателен при `reason = 'other'`; проставляет `needs_revision`/`revision_note`; пишет **1** запись `request_messages(kind='revision')`, событие `returned` (`payload.period_ids`, для `approved` также `approval_cancelled=true` и `refunded_vacation_days`), уведомление `request_returned` |
| `pending → approved` | `POST /api/v1/vacation-requests/{id}/approve` | `manager` (в scope), `admin` | Пишет `vacation_deduction` на `total_vacation_days` | Блокирующая проверка `confirmed`-коллизий с `end_date >= today` (обход через `force: true` с обязательным обоснованием); событие `approved` или `approved_with_reason`; уведомление `request_approved`; синхронизация `collision_notifications` |
| `pending \| revision → rejected` | `POST /api/v1/vacation-requests/{id}/reject` | `manager` (в scope), `admin` | Освобождает резерв | Без записи в журнал баланса; событие `rejected`; уведомление `request_rejected`; синхронизация `collision_notifications` |
| `draft \| pending \| revision → withdrawn` | `POST /api/v1/vacation-requests/{id}/withdraw` | Только владелец (`employee`) | Освобождает резерв (если был) | Финальный статус; событие `withdrawn`; синхронизация `collision_notifications` |
| `draft \| pending \| revision → cancelled` | `POST /api/v1/vacation-requests/{id}/cancel` | `manager` (в scope), `admin` (+ автоотмена при архивации сотрудника) | Освобождает резерв | `employee` получает `403` (для него — `/withdraw`); событие `cancelled`; синхронизация `collision_notifications` |
| `approved → cancelled` | `POST /api/v1/vacation-requests/{id}/cancel` | **Только `admin`** (`403` для `manager` и `employee`) | Пишет `vacation_refund` на `total_vacation_days` | Обязательный `comment` (обоснование отмены согласования); событие `approval_cancelled`; уведомление сотруднику; синхронизация `collision_notifications` |

### 3.6. Контракты `POST` / `PATCH` (чистый переход без dual-input)
- `POST /api/v1/vacation-requests`: принимает `{ employee_id, periods: [{ start_date, end_date }], comment? }`; всегда создаёт заявку в `draft`.
- `PATCH /api/v1/vacation-requests/{id}`: принимает `{ periods?: [{ id?: int, start_date, end_date }], comment? }`:
  - **дублирующиеся `id` периодов в одном `PATCH` → `422 Unprocessable Content`**;
  - `id` периода, не принадлежащий этой заявке → `422`;
  - существующий `id` → обновление на месте (сохраняет `request_messages.period_id`);
  - элемент без `id` → создание нового периода;
  - существующий период, отсутствующий в новом списке → удаление (`request_messages.period_id` становится `NULL` через `ON DELETE SET NULL`);
  - пустой `periods: []` → `422`.
- Ответ `VacationRequestResponse`: `id`, `employee_id`, `planning_year`, `status`, `periods[]`, `total_calendar_days`, `total_vacation_days`, `total_excluded_holidays`, `unverified_years`, `comment`, `submitted_at`, `reviewer_id`, `reviewed_at`, `decision_comment`, `created_at`, `updated_at`.
- `POST /api/v1/vacation-requests/preview-collisions`: принимает `{ employee_id, periods: [{ start_date, end_date }], exclude_request_id?, target_status: "pending" | "approved" }` и проверяет самопересечения внутри `periods[]` + пересечения с чужими отпусками по всем периодам.
- Существующие `pytest`-тесты и админские формы обновляются в том же PR (без поддержки старого плоского `{ start_date, end_date }`).

### 3.7. Блокирующие правила кампании на `POST .../submit` (для `employee`)
Если за `planning_year` существует `PlanningCampaign` (для `manager`/`admin` проверка окна и статуса пропускается; при отсутствии кампании за год блокировки по правилам кампании не применяются, остаётся только диагностика в `compliance.py`):
1. `campaign.status == 'active'`.
2. **Окно дат**:
   - `draft → pending`: `intake_start_date <= today <= intake_end_date`;
   - `revision → pending`: `today <= approval_end_date` (чтобы сотрудник мог доработать заявку, возвращённую после закрытия приёма).
3. **`max_periods`** (проверяется, только если `campaign.max_periods is not None`):
   - `other_active_periods_count` = число периодов во всех заявках сотрудника за `planning_year` со статусом `pending | revision | approved` и **`id <> current_request.id`** (при `revision → pending` старая версия самой заявки исключается);
   - требуется `other_active_periods_count + len(current_request.periods) <= campaign.max_periods`.
4. **`min_continuous_days`** (измеряется в **`vacation_days`**, как в `compliance.py`): заявка проходит, если выполнено **хотя бы одно** условие:
   - `employee.annual_vacation_days < campaign.min_continuous_days`;
   - среди периодов других активных заявок (`pending | revision | approved`, `id <> current_request.id`) + `current_request.periods` за `planning_year` уже есть период с `vacation_days >= campaign.min_continuous_days`;
   - **остаётся возможность добрать длинную часть**: `(campaign.max_periods is None OR other_active_periods_count + len(current_request.periods) < campaign.max_periods)` **AND** `available_balance_after >= campaign.min_continuous_days` (где `available_balance_after` вычислен без задвоения собственного резерва заявки по формуле п. 3.4).

### 3.8. Совместимость с Excel 1С, Гантом, коллизиями и `compliance`
- `GET /api/v1/reports/vacation-schedule.xlsx`: плоский лист «График отпусков» разворачивается по `vacation_request_periods` (**строго 1 строка = 1 период**).
- `GET /api/v1/control-groups/{id}/gantt` и расчёт коллизий: строят полосы по `vacation_request_periods`; статусы `pending | revision | approved` (при `scope`/роли `employee` — см. п. 2.2–2.3).
- `compliance.py`: продолжает работать как неблокирующая диагностика на уровне периодов (`vacation_days`).

---

## 4. Сообщения по заявке (`request_messages`)

### 4.1. Схема БД
| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `id` | `INTEGER` | `PK GENERATED ALWAYS AS IDENTITY` | ID сообщения |
| `request_id` | `INTEGER` | `NOT NULL FK vacation_requests(id) ON DELETE CASCADE` | Заявка |
| `period_id` | `INTEGER` | `NULL FK vacation_request_periods(id) ON DELETE SET NULL` | Опциональный период |
| `author_account_id` | `INTEGER` | `NULL FK accounts(id) ON DELETE SET NULL` | `NULL` для `system` |
| `author_role` | `VARCHAR(20)` | `NOT NULL CHECK IN ('employee','manager','admin','system')` | Роль автора на момент отправки |
| `kind` | `VARCHAR(20)` | `NOT NULL CHECK IN ('message','revision','comment')` | Тип записи |
| `reason` | `VARCHAR(50)` | `NULL` | Код причины при `kind = 'revision'` |
| `text` | `VARCHAR(800)` | `NOT NULL CHECK (btrim(text) <> '')` | Текст (выровнено с фронтом `800`) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Время создания |

Отдельное поле `read_at` в `request_messages` не хранится — прочитанность ведётся через `workflow_notifications`.

### 4.2. Контракты и правила
- `GET /api/v1/vacation-requests/{id}/messages` — доступ: владелец, `manager` в scope (для не-`draft` заявок), `admin`.
- `POST /api/v1/vacation-requests/{id}/messages` — `{ text: str (1..800), period_id?: int | null, kind?: "message" | "comment" }` (`period_id`, если передан, обязан принадлежать `request_id`, иначе `422`).
- При `POST .../return`:
  - если `len(period_ids) == 1`: пишется **1** сообщение `kind = 'revision'` с `period_id = period_ids[0]`;
  - если `len(period_ids) > 1`: пишется **1** сообщение `kind = 'revision'` с **`period_id = NULL`** (без дублирования в ленте); полный список `period_ids` фиксируется в `vacation_request_events.payload`;
  - для `approved`-заявки (в том числе при вызове «Запросить изменение» из Ганта/коллизий) согласование отменяется с записью `vacation_refund`, заявка переходит в `revision` и доступна сотруднику для редактирования и повторной отправки; повторное согласование после доработки создаёт новую запись `vacation_deduction`, поэтому уникальность пары `(vacation_request_id, entry_type)` в `vacation_balance_entries` снята.
- Каждое пользовательское сообщение создаёт событие `message`/`comment` в `vacation_request_events` и `workflow_notification` (`manager_message` или `employee_reply` с фоллбэком на `admin`).

---

## 5. Единые уведомления (`/api/v1/notifications/feed`)

### 5.1. Таблицы
- **`collision_notifications`**: без структурных изменений (жизненный цикл `active → resolved` и старые `/api/v1/notifications*` сохраняются по [ADR 0004](../adr/0004-collision-analysis-gantt-and-notification-lifecycle.md)).
- **`workflow_notifications`** (новая таблица):

| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `id` | `INTEGER` | `PK GENERATED ALWAYS AS IDENTITY` | ID записи |
| `recipient_account_id` | `INTEGER` | `NOT NULL FK accounts(id) ON DELETE CASCADE` | Получатель |
| `actor_account_id` | `INTEGER` | `NULL FK accounts(id) ON DELETE SET NULL` | Инициатор события |
| `type` | `VARCHAR(40)` | `NOT NULL CHECK` по 15 типам | Тип события |
| `title` | `VARCHAR(200)` | `NOT NULL` | Короткий заголовок |
| `text` | `VARCHAR(800)` | `NOT NULL` | Описание |
| `link` | `VARCHAR(300)` | `NULL` | Относительный маршрут UI |
| `is_read` | `BOOLEAN` | `NOT NULL DEFAULT false` | Признак прочитанности |
| `read_at` | `TIMESTAMPTZ` | `NULL` | Момент прочтения |
| `dedup_key` | `VARCHAR(160)` | `NULL` | Ключ дедупликации (для `deadline_approaching` и др.) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Время создания |

Частичный уникальный индекс: `uq_workflow_notifications_dedup` на `(recipient_account_id, dedup_key) WHERE dedup_key IS NOT NULL`.

Типы `WorkflowNotificationType` (15 значений из PR #92/#101):
- сотрудник: `request_approved`, `request_returned`, `request_rejected`, `request_comment`, `manager_message`, `campaign_started`, `deadline_approaching`;
- руководитель: `request_submitted`, `employee_reply`, `collision_in_group`, `deadline_approaching`;
- администратор: `campaign_started`, `campaign_completed`, `problem_group`, `import_completed`, `import_failed` (последние два активируются с модулем импорта).

### 5.2. Генерация событий
- **Синхронно в транзакциях**: все события заявок, сообщений, публикаций/завершения кампаний и ручного запуска коллизий (`collision_in_group` руководителям в scope с фоллбэком на `admin`).
- **Лениво при чтении `/notifications/feed`**: `deadline_approaching` (если до `intake_end_date` или `approval_end_date` активной кампании осталось `<= 3` календарных дней и дата ещё не прошла):
  - `dedup_key = "deadline:{campaign_id}:{intake_end|approval_end}"`;
  - вставка через `INSERT ... ON CONFLICT (recipient_account_id, dedup_key) WHERE dedup_key IS NOT NULL DO NOTHING`;
  - **таргетинг только по открытым действиям**:
    - для `employee` (этап `intake_end`): только если нет заявки за `campaign.year` в статусе `pending | approved`;
    - для `manager`/`admin` (этап `approval_end`): только если в их `responsibility_scope` есть хотя бы одна заявка за `campaign.year` в статусе `pending`.

### 5.3. Эндпоинты единой ленты
- `GET /api/v1/notifications/feed?is_read=&type=&limit=&offset=`:
  - получатель **всегда** берётся из текущего JWT (query-параметр `recipient_account_id` игнорируется или отклоняется для не-админа; рекомендуется не принимать его вовсе для чтения собственной ленты);
  - детерминированный `UNION ALL` из `collision_notifications` (через `accounts.employee_id`) и `workflow_notifications` с сортировкой `ORDER BY created_at DESC, source ASC, entity_id DESC`;
  - элемент ответа: `{ id: "col:42" | "wf:105", source: "collision" | "workflow", entity_id: number, type, title, text, link, is_read, created_at, actor }`;
  - обёртка: `{ items, total, unread_count, limit, offset }`.
- `POST /api/v1/notifications/feed/{feed_id}/read`: парсит префикс `col:` / `wf:` (невалидный формат → `422`), обновляет только запись текущего JWT-получателя (чужая/несуществующая → `404`).
- `POST /api/v1/notifications/feed/read-all`: отмечает прочитанными все непрочитанные записи текущего JWT-получателя в обеих таблицах.
- Старые `POST /api/v1/notifications/{id}/read` и `POST /api/v1/notifications/read-all` остаются работать исключительно с `collision_notifications`.

---

## 6. История, протокол аудита и журнал выгрузок Excel

### 6.1. Таблицы событий
- **`vacation_request_events`**: `id`, `request_id` (`FK CASCADE`), `event_type` (`created | submitted | resubmitted | period_changed | message | comment | returned | approved | approved_with_reason | rejected | withdrawn | approval_cancelled | cancelled`), `actor_account_id` (`NULL FK SET NULL`), `comment VARCHAR(800) NULL`, `payload JSONB NOT NULL DEFAULT '{}'`, `is_draft_event BOOLEAN NOT NULL DEFAULT false`, `created_at`.
- **`control_group_events`**: `id`, `control_group_id` (`FK CASCADE`), `event_type` (`created | updated | archived | member_added | member_removed | role_changed`), `actor_account_id` (`NULL FK SET NULL`), `payload JSONB NOT NULL DEFAULT '{}'`, `created_at`.
- **`planning_campaign_events`**: существующая таблица без изменений.

### 6.2. Эндпоинты истории и аудита
- `GET /api/v1/vacation-requests/{id}/history`: владелец, `manager` в scope (только для не-`draft` заявок, **исключая строки с `is_draft_event = true`**), `admin`.
- `GET /api/v1/control-groups/{id}/history`: `manager` в scope, `admin` (`403` для `employee` и вне scope).
- `GET /api/v1/audit/protocol?scope=&entity_id=&type=&author_id=&date_from=&date_to=&limit=&offset=`:
  - **`403` для `employee`**;
  - `UNION ALL` по трём таблицам событий с детерминированной сортировкой `ORDER BY created_at DESC, scope ASC, id DESC`;
  - для `manager`: фильтруется по `responsibility_scope` (события кампаний видны всем `manager`/`admin`, события групп и заявок — только в контуре, **события с `is_draft_event = true` исключены**);
  - ответ: `{ schema_version: "1.0", items, total, limit, offset }`.

### 6.3. Серверный журнал выгрузок (`export_journal`)
| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `id` | `INTEGER` | `PK GENERATED ALWAYS AS IDENTITY` | ID записи |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Момент выгрузки |
| `user_account_id` | `INTEGER` | `NULL FK accounts(id) ON DELETE SET NULL` | Кто выгрузил |
| `user_name` | `VARCHAR(255)` | `NOT NULL` | Снэпшот ФИО/email |
| `year` | `SMALLINT` | `NOT NULL` | Год отчёта |
| `department` | `VARCHAR(150)` | `NULL` | Фильтр подразделения |
| `control_group_id` | `INTEGER` | `NULL FK control_groups(id) ON DELETE SET NULL` | Фильтр группы |
| `control_group_name` | `VARCHAR(150)` | `NULL` | Снэпшот названия группы |
| `status_filter` | `VARCHAR(50)` | `NOT NULL` | `"approved"` \| `"approved_pending"` \| перечисление |
| `template` | `VARCHAR(50)` | `NOT NULL DEFAULT '1С: ЗУП 3.1'` | Шаблон |
| `file_name` | `VARCHAR(255)` | `NOT NULL` | Имя файла из `Content-Disposition` |
| `file_size` | `INTEGER` | `NOT NULL CHECK (>= 0)` | Размер `.xlsx` в байтах |
| `download_url` | `VARCHAR(500)` | `NULL` | Ссылка с query-параметрами для повторной генерации |

- Запись создаётся **только на сервере внутри `GET /api/v1/reports/vacation-schedule.xlsx`** после успешной генерации файла. Эндпоинт `POST /api/v1/reports/export-journal` **не создаётся**.
- Бинарные `.xlsx`-файлы на диске/в БД не хранятся.
- `GET /api/v1/reports/export-journal?year=&department=&control_group_id=&limit=&offset=`: `manager+`, фильтруется по `responsibility_scope` (`manager` с `groups`/`department` видит только выгрузки внутри своего контура).

---

## 7. План вертикальных тикетов / PR

> [!IMPORTANT]
> **Ограничение для `web/` во всех тикетах:** визуальную вёрстку, стили и разметку существующих компонентов не переделывать — только подключать реальные API, удалять временные mock/`localStorage`-слои и точечно вставлять недостающий баннер/уведомления на существующих компонентах.

Каждый тикет, добавляющий таблицы БД, обязан обновить `TRUNCATE_TABLES_SQL` в `backend/tests/conftest.py` и `TRUNCATE_ALL_SQL` в `backend/src/seed.py`, а `pytest`-тесты складываются в подпапки `backend/tests/<feature_name>/` с `__init__.py`.

```mermaid
flowchart LR
    T1["#102: scope и приватность"] --> T2["#103: export_journal"]
    T1 --> T3["#104: multi-period + submit"]
    T3 --> T4["#105: return/withdraw/cancel + messages"]
    T4 --> T5["#106: history и audit/protocol"]
    T4 --> T6["#107: workflow_notifications и feed"]
```

| Тикет | Ветка | Блокируется | Состав изменений (backend + web) | Миграции Alembic |
| --- | --- | --- | --- | --- |
| **#102** | `feat/scope-and-employee-privacy` | — | `services/scope.py`, `selectinload(scope_groups)`, фильтрация существующих роутеров по `responsibility_scope`, рекурсивный `UNION` CTE для `department`, кросс-отдельный read-only Гант, усечённые профили коллег и C5-фильтрация для `employee`, вычисляемые руководители (с фоллбэком на `admin`) для C3; в `web/` точечный баннер «Обратитесь к администратору» | Нет |
| **#103** | `feat/export-journal` | **#102** | Таблица `export_journal`, серверная запись внутри `GET /reports/vacation-schedule.xlsx`, scoped `GET /reports/export-journal`; в `web/` удалить `POST /export-journal` и `localStorage`-fallback в `useExportJournal.ts` | `export_journal` |
| **#104** | `feat/multi-period-vacation-requests` | **#102** | Атомарный переход `vacation_request_periods` + миграция `1 → 1+1`, `VARCHAR(800)`, 7 статусов, резерв по `pending \| revision`, чистый `POST`/`PATCH` (`id` upsert/diff, дубликат `id` → `422`, баланс без задвоения себя), `DELETE` черновика, `submit` (`draft → pending`, блокировка по кампании с `max_periods is not None` и feasibility `min_continuous_days`), `preview-collisions` на `periods[]`, адаптация `compliance`/`gantt`/`collisions`/`vacation_schedule_export` и старых тестов; в `web/` подключить создание/черновик/отправку (C1–C3) | `vacation_request_periods` + перенос данных |
| **#105** | `feat/revision-withdraw-and-messages` | **#104** | `request_messages` (`ON DELETE SET NULL`, `800`), `POST .../return` (`period_ids[]`, 1 сообщение с `period_id = NULL` при нескольких периодах, удержание резерва), `PATCH`/`submit` в `revision` (баланс без задвоения себя, сброс флагов замечаний, допуск до `approval_end_date`, исключение своей заявки из `max_periods`), `POST .../withdraw`, `POST .../cancel` (`admin`-only для `approved → cancelled`), `GET/POST .../messages`; в `web/` подключить R3/R5/C3/C4 и удалить `employee-store.ts` | `request_messages` |
| **#106** | `feat/request-history-and-audit-protocol` | **#105** | `vacation_request_events` (`is_draft_event`), `control_group_events`, запись событий во всех мутациях, `GET .../history`, `GET /audit/protocol` (`UNION ALL`, `403` для `employee`, скрытие `draft` от `manager`); в `web/` подключить R7 и окончательно удалить `mock-store.ts` | `vacation_request_events`, `control_group_events` |
| **#107** | `feat/unified-notifications-feed` | **#105** | `workflow_notifications` (`dedup_key` partial unique index), синхронная генерация событий (с фоллбэком на `admin`), ленивый `deadline_approaching` (`ON CONFLICT DO NOTHING` + открытые действия), `GET /notifications/feed` (`UNION ALL`, `col:`/`wf:`, JWT-получатель), `POST /feed/{feed_id}/read` и `/feed/read-all`; в `web/` включить единый колокольчик и `/notifications` (R + C6) | `workflow_notifications` |

Исходные #90 и #99 остаются открытыми трекинговыми задачами; тикеты ссылаются на них (`Refs #90`, `Refs #99`).
