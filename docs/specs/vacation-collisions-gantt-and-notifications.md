# Спецификация модуля «Анализ коллизий, проверки ТК РФ / ЛНД, диаграмма Ганта и уведомления»

Документ фиксирует доменную логику, схему БД PostgreSQL, расширение существующих сервисов и REST API контракт (OpenAPI) для контроля **Коллизий взаимозаменяемости**, диагностического аудита правил ТК РФ и ЛНД, построения сводки **Диаграммы Ганта контрольной группы** и хранения/API внутренних **Уведомлений о коллизиях**.

Связанные документы:
- [GLOSSARY.md](../../GLOSSARY.md) — единый словарь доменных терминов;
- [0002-employee-role-matrix-model.md](../adr/0002-employee-role-matrix-model.md) — модель ролевой матрицы в контрольных группах;
- [0003-vacation-balance-ledger-and-request-lifecycle.md](../adr/0003-vacation-balance-ledger-and-request-lifecycle.md) — жизненный цикл заявок на отпуск;
- [0004-collision-analysis-gantt-and-notification-lifecycle.md](../adr/0004-collision-analysis-gantt-and-notification-lifecycle.md) — ADR по правилам коллизий, выбору цвета Ганта и жизненному циклу уведомлений;
- [vacation-requests-and-balances.md](./vacation-requests-and-balances.md) — спецификация заявок и балансов отпускных дней.

---

## 1. Границы задачи

### В рамках модуля
- Движок расчёта **Коллизий взаимозаменяемости** (`potential` / `confirmed`) и предупреждений **Отсутствие дублёра** по **Ролевой матрице** (`group_role_assignments`) и **Производственному календарю**.
- Расширение `POST /api/v1/vacation-requests/{request_id}/approve` проверкой актуальных подтверждённых коллизий с флагом обхода `force: bool = False` и новый dry-run endpoint `POST /api/v1/vacation-requests/preview-collisions`.
- Диагностический сервис и API проверки **Нарушений правил ТК РФ и ЛНД** за календарный год.
- Сводный API **Диаграммы Ганта контрольной группы** (`GET /api/v1/control-groups/{group_id}/gantt`) с полосами отпусков, `primary_color`, коллизиями и диагностикой ТК РФ / ЛНД.
- Модель хранения (`collision_notifications`), REST API и транзакционная актуализация внутренних **Уведомлений о коллизиях**.

### Вне рамок модуля
- Внешняя доставка уведомлений (email, Telegram, push, webhooks) и фоновые планировщики/очереди.
- Аутентификация, авторизация и ролевая модель доступа (RBAC) — эндпоинты принимают `sender_employee_id` / `recipient_employee_id` аналогично `reviewer_id` в `vacation_requests`.
- Настраиваемые таблицы квот по группам/ролям и пользовательский редактор параметров ЛНД.
- Клиентский интерфейс визуализации в `web/`.

---

## 2. Схема базы данных (PostgreSQL + SQLAlchemy 2.0)

Существующие таблицы `employees`, `control_groups`, `roles`, `group_role_assignments`, `vacation_requests`, `vacation_balance_entries`, `calendar_days` и `calendar_years` **не изменяются**. Добавляется одна таблица для внутренних уведомлений.

### 2.1. Таблица `collision_notifications`

| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `id` | `INTEGER` | `PRIMARY KEY GENERATED ALWAYS AS IDENTITY` | Суррогатный первичный ключ |
| `recipient_employee_id` | `INTEGER` | `NOT NULL`, `REFERENCES employees(id) ON DELETE RESTRICT` | Получатель уведомления (участник коллизии) |
| `sender_employee_id` | `INTEGER` | `NULL`, `REFERENCES employees(id) ON DELETE RESTRICT` | Опциональный инициатор отправки |
| `control_group_id` | `INTEGER` | `NOT NULL`, `REFERENCES control_groups(id) ON DELETE RESTRICT` | Контрольная группа, в которой выявлена коллизия |
| `role_id` | `INTEGER` | `NOT NULL`, `REFERENCES roles(id) ON DELETE RESTRICT` | Роль, по которой нарушена взаимозаменяемость |
| `collision_start_date` | `DATE` | `NOT NULL` | Дата начала интервала коллизии |
| `collision_end_date` | `DATE` | `NOT NULL`, `CHECK (collision_start_date <= collision_end_date)` | Дата окончания интервала коллизии |
| `severity` | `VARCHAR(20)` | `NOT NULL`, `CHECK (severity IN ('potential', 'confirmed'))` | Степень подтверждения коллизии (`potential` \| `confirmed`) |
| `status` | `VARCHAR(20)` | `NOT NULL`, `DEFAULT 'active'`, `CHECK (status IN ('active', 'resolved'))` | Актуальность конфликта (`active` \| `resolved`) |
| `message` | `VARCHAR(500)` | `NOT NULL`, `CHECK (btrim(message) <> '')` | Текст уведомления (переданный или сгенерированный) |
| `read_at` | `TIMESTAMPTZ` | `NULL` | Момент прочтения получателем (`NULL` — не прочитано) |
| `resolved_at` | `TIMESTAMPTZ` | `NULL` | Момент автоматического закрытия при устранении коллизии |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время создания уведомления |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время последнего обновления (сдвиг дат, прочтение, закрытие) |

**Проверочные ограничения и индексы:**
- `ck_collision_notifications_resolved_consistency`: `(status = 'active' AND resolved_at IS NULL) OR (status = 'resolved' AND resolved_at IS NOT NULL)` — согласованность статуса и времени закрытия.
- `ix_collision_notifications_recipient_status`: `INDEX ON collision_notifications (recipient_employee_id, status, read_at, created_at DESC, id DESC)` — выборка списка уведомлений и непрочитанных счётчиков сотрудника.
- `ix_collision_notifications_group_role_status`: `INDEX ON collision_notifications (control_group_id, role_id, status, collision_start_date, collision_end_date)` — быстрый поиск `active`-уведомлений при пересчёте и дедупликации.
- `ix_collision_notifications_sender_id`: `INDEX ON collision_notifications (sender_employee_id)`.

---

## 3. Бизнес-правила и доменные алгоритмы

### 3.1. Анализ коллизий взаимозаменяемости

1. **Область участия:**
   - В расчёт входят только активные **Контрольные группы** (`control_groups.is_active = true`), только активные **Сотрудники** (`employees.is_active = true`) из `group_role_assignments` и только **Заявки на отпуск** со статусами `pending` и `approved`.
   - Сотрудник, занимающий в одной контрольной группе несколько **Ролей**, в дни своего отпуска отсутствует по **каждой** из своих ролей.
2. **Учёт рабочих дней:**
   - Проверка покрытия ведётся только по **рабочим дням** согласно **Производственному календарю**: рабочий день — дата, не являющаяся `holiday` и `day_off` в `calendar_days`, и для базовой пятидневки (при отсутствии записи в `calendar_days`) приходящаяся на Пн–Пт; записи `working_day` (в т.ч. рабочие сб/вс) и `shortened` считаются рабочими днями.
   - Наложения отпусков, целиком приходящиеся на выходные и праздничные дни, коллизий и предупреждений не образуют.
3. **Классификация на рабочий день `d` для пары `(control_group_id, role_id)`:**
   - Пусть `N` — количество активных сотрудников на роли `role_id` в группе `control_group_id`, а `A(d)` — множество из них, имеющих на дату `d` активную заявку (`pending` или `approved`).
   - Если `N >= 2` и `|A(d)| == N` (на рабочем месте `0` активных носителей роли) → **Коллизия взаимозаменяемости** (`kind = "collision"`):
     - `severity = "confirmed"`, если все заявки участников коллизии на дату `d` имеют статус `approved`;
     - `severity = "potential"`, если хотя бы одна из участвующих заявок на дату `d` имеет статус `pending`.
   - Если `N == 1` и `|A(d)| == 1` → **Отсутствие дублёра** (`kind = "no_backup"`, `severity = "warning"`).
4. **Склейка дней в непрерывные интервалы:**
   - Последовательные рабочие дни с одинаковым `(control_group_id, role_id, kind, severity)` и одинаковым набором пар `(employee_id, request_id)` объединяются в один интервал `[start_date..end_date]`.
   - Если между двумя такими рабочими днями лежат исключительно **нерабочие дни** (обычные выходные, `holiday`, `day_off`), промежуток не разрывается и объединяется в один непрерывный календарный интервал `[first_work_day..last_work_day]`.
   - Поля `working_days_count` (число рабочих дней внутри интервала, на которых зафиксирован конфликт) и `affected_employees` / `request_ids` возвращаются вместе с интервалом.

### 3.2. Блокировка согласования (`POST /api/v1/vacation-requests/{request_id}/approve`) и `preview-collisions`

1. **Расширение тела `VacationRequestDecision` для `approve`:**
   - Добавляется опциональное поле `force: bool = False` (для `reject` игнорируется или используется отдельная схема `VacationRequestApproveDecision(VacationRequestDecision)` с `force: bool = False` — обратная совместимость при пустом теле сохраняется).
2. **Проверка при `approve`:**
   - Внутри транзакции (после проверки прав/статуса/баланса и после взятия блокировки `SELECT ... FOR UPDATE` — при необходимости в детерминированном порядке на активных участников затронутых групп или сериализуя через транзакционный расчёт) моделируется перевод заявки `request_id` в статус `approved`.
   - Проверяются **все активные контрольные группы**, в которых состоит `employee_id`.
   - Если перевод заявки в `approved` порождает хотя бы одну **подтверждённую (`confirmed`)** коллизию (среди `approved`-заявок) с `collision_end_date >= today` (по текущей дате `date.today()`), и `force == False`:
     - операция отклоняется с `409 Conflict` с детализацией конфликтующих групп, ролей, интервалов и участников;
     - чужие `pending`-заявки (`potential` коллизии) и предупреждения `no_backup` **никогда** не блокируют `approve`;
     - полностью прошедшие коллизии (`collision_end_date < today`) также не блокируют `approve`;
     - при `force == True` утверждение выполняется штатно со списанием в журнал баланса.
3. **Предпросмотр (`POST /api/v1/vacation-requests/preview-collisions`):**
   - Принимает `{ employee_id, start_date, end_date, exclude_request_id?: int, target_status?: "pending" | "approved" = "pending" }`.
   - Если `employee_id` не найден → `404`; если `employee.is_active == False` → `409 Conflict`.
   - Если передан `exclude_request_id` и заявка не найдена → `404`; если `request.employee_id != employee_id` → `422`.
   - Без записи в БД моделирует виртуальную заявку `(start_date..end_date)` в `target_status` (заменяя `exclude_request_id`, если указан) и возвращает:
     - `collisions`: список `collision` и `no_backup` во всех активных группах `employee_id`, в которых участвует моделируемая заявка (включая её период);
     - `would_block_approve`: `bool` (`True`, если при `approved` возникает хотя бы одна `confirmed` коллизия с участием моделируемой заявки и `collision_end_date >= today`);
     - `compliance`: результаты проверок ТК РФ / ЛНД для `employee_id` с учётом моделируемой заявки по всем уникальным календарным годам периода `[start_date.year .. end_date.year]`.

### 3.3. Диагностические проверки правил ТК РФ и ЛНД

> **Расширение модулем кампаний планирования:** при наличии записи **Кампании планирования** за год `year` порог `tk_125_min_14_days` берётся из `campaign.min_continuous_days` (вместо дефолтных `14`) и добавляется 5-я диагностическая проверка `max_vacation_periods`; подробнее см. [planning-campaigns.md](./planning-campaigns.md#33-интеграция-с-модулем-диагностики-тк-рф--лнд-compliancepy).

Проверки **не блокируют** создание, изменение или утверждение заявок, а возвращаются в `GET /api/v1/employees/{employee_id}/compliance?year=...`, в `preview-collisions` и в сводке Ганта.

Для заданного сотрудника и календарного `year` анализируются заявки в статусах `pending` и `approved` (либо согласно фильтру статусов в Ганте):

1. **`tk_125_min_14_days`** (`status: "ok" | "violation"`, `severity: "warning"`):
   - Если `employee.annual_vacation_days < 14` → правило помечается как `not_applicable` / `ok` (нарушение не фиксируется).
   - Иначе проверяется наличие хотя бы одной заявки из выборки, у которой `start_date.year == year` и полный снэпшот `vacation_days >= 14`. Если такой заявки нет → нарушение.
2. **`annual_quota_distribution`** (`status: "ok" | "violation"`, `severity: "warning"`):
   - Для каждой заявки, пересекающейся с `[year-01-01 .. year-12-31]`, через сервис производственного календаря вычисляется число **Списываемых дней отпуска**, приходящихся строго на отрезок `max(start_date, year-01-01) .. min(end_date, year-12-31)`.
   - Сумма этих дней `planned_days_in_year` сравнивается с `employee.annual_vacation_days`: если `planned_days_in_year < employee.annual_vacation_days`, фиксируется предупреждение с указанием `remaining_to_plan = annual_vacation_days - planned_days_in_year`.
3. **`non_working_days_only`** (`status: "ok" | "violation"`, `severity: "warning"`):
   - Для каждой заявки, пересекающейся с `year`, по **Производственному календарю** подсчитывается число рабочих дней внутри `[start_date..end_date]`. Если для одной или нескольких заявок `working_days == 0` (например, отпуск взят только на Сб–Вс), фиксируется предупреждение со списком `request_ids`.
4. **`unverified_calendar_years`** (`status: "ok" | "violation"`, `severity: "info"` / `"warning"`):
   - Если среди заявок сотрудника, пересекающихся с `year`, в поле `unverified_years` присутствуют годы без подтверждённой **Ревизии календаря года** (или для самого `year` отсутствует запись в `calendar_years` при наличии заявок в этом году) — возвращается предупреждение со списком неподтверждённых годов и затронутых `request_ids`.

Для архивных сотрудников (`is_active = false`) расчёт выполняется по тем же правилам; в ответе явно возвращается `is_active`.

### 3.4. Сводка диаграммы Ганта (`GET /api/v1/control-groups/{group_id}/gantt`)

- Параметры запроса: `year: int` (диапазон `1900..2100`, обязательный), `statuses: list[Literal["pending", "approved"]]` (по умолчанию `["pending", "approved"]`, пустой список или дубликаты обрабатываются корректно — при пустом значении по умолчанию оба статуса).
- Если `group_id` не найден → `404 Not Found`.
- **Участники группы в ответе:**
  - Включаются все активные сотрудники (`is_active = true`), назначенные в `group_role_assignments` данной группы.
  - Архивные сотрудники (`is_active = false`) из `group_role_assignments` включаются **только если** у них есть хотя бы одна `approved`-заявка, пересекающаяся с `[year-01-01 .. year-12-31]` (в расчёте активного покрытия ролей для коллизий они не участвуют).
  - Сортировка участников: стандартная для проекта (`last_name ASC, first_name ASC, COALESCE(middle_name, '') ASC, id ASC`).
- **Роли и выбор цвета (`primary_color`):**
  - У каждого участника возвращается список его ролей в группе `roles`, отсортированный по `role_id ASC`.
  - `primary_color` выбирается детерминированно как `roles[0].color` (цвет роли с минимальным `role_id`).
- **Полосы отпусков (`vacations`):**
  - Включаются заявки участника с выбранными `statuses`, пересекающие `[year-01-01 .. year-12-31]`, отсортированные по `start_date ASC, id ASC`.
  - Каждая полоса содержит: `request_id`, `start_date`, `end_date`, `display_start_date = max(start_date, year-01-01)`, `display_end_date = min(end_date, year-12-31)`, `status`, `calendar_days`, `vacation_days`, `excluded_holidays`, `unverified_years`, `working_days`.
- **Единый срез для коллизий и проверок ТК РФ / ЛНД:**
  - Если в `statuses` передан только `["approved"]`, то и `collisions` (включая `no_backup`), и `compliance` участников считаются **только по `approved`-заявкам**.
  - Если `control_group.is_active == False` (архивная группа),endpoint возвращает `200 OK` с историческими участниками (у кого есть `approved`-заявки за `year`) и `collisions = []`.

### 3.5. Внутренние уведомления о коллизиях (`collision_notifications`)

1. **Явная инициация (`POST /api/v1/notifications/collisions`):**
   - Принимает `control_group_id`, опциональные фильтры: `role_id`, `date_from`, `date_to`, `recipient_employee_ids`, `sender_employee_id`, `message`.
   - Валидация: группа не найдена → `404`; группа архивная → `409`; `sender_employee_id` не найден → `404`, архивный → `409`; `date_from > date_to` → `422`. Если переданы `recipient_employee_ids`, проверяется существование сотрудников (`404`) и активность (`409` при явном указании архивного).
   - Вычисляются актуальные **только `error`-коллизии** группы (не `no_backup`), у которых `collision_end_date >= today` (и пересекаются с `[date_from..date_to]`, если задан).
   - Если передан фильтр и под него попали только прошедшие коллизии либо в группе по указанным критериям нет актуальных коллизий: возвращается сводка с нулями (или `409 Conflict`, если явно переданы только прошедшие даты `date_to < today` — зафиксировать `422`/`409` при `date_to < today`).
   - Для каждого активного участника каждой подходящей коллизии (с учётом `recipient_employee_ids`, если указаны):
     - если `message` не передан, генерируется текст вида: `«Коллизия в группе «{group_name}» по роли «{role_name}» с {start} по {end}: необходимо согласовать перенос дат отпуска.»`;
     - **дедупликация:** ищется существующее `active`-уведомление с теми же `(recipient_employee_id, control_group_id, role_id)` и пересекающимся интервалом (`existing.collision_start_date <= new_end AND existing.collision_end_date >= new_start`);
       - если найдено — обновляются `collision_start_date`, `collision_end_date`, `severity`, `sender_employee_id` (если передан), `message` (если передан явно) и `updated_at` (счётчик `updated += 1`);
       - если не найдено — создаётся новая строка со статусом `active` (`created += 1`).
2. **Синхронное автозакрытие и актуализация (`reconcile`):**
   - Выполняется внутри той же транзакции БД при любом изменении, способном повлиять на коллизии:
     - создание, редактирование (`PATCH`), утверждение (`approve`), отклонение (`reject`), отмена (`cancel`) `VacationRequest`;
     - изменение состава или ролей группы (`PUT .../members/{id}/roles`, `DELETE .../members/{id}`);
     - архивация или реактивация `Employee` (`DELETE` / `PATCH`) или `ControlGroup` (`DELETE` / `PATCH`);
     - правки `calendar_days` (добавление/удаление праздников или рабочих выходных меняет набор рабочих дней — также вызывает `reconcile` затронутых `active`-уведомлений).
   - Логика `reconcile` для затронутых групп/сотрудников:
     - заново рассчитываются актуальные `error`-коллизии (`end_date >= today`);
     - для каждого `active`-уведомления проверяется, существует ли для `(recipient_employee_id, control_group_id, role_id)` актуальная коллизия с пересекающимся интервалом;
     - если существует — обновляются `collision_start_date`, `collision_end_date` и `severity` (если изменились);
     - если коллизия для данного сотрудника исчезла (или группа/сотрудник архивированы, или коллизия стала только `no_backup` / ушла в прошлое `< today`) — уведомление переводится в `status = "resolved"`, `resolved_at = now()`.
3. **Просмотр и отметка прочтения:**
   - `GET /api/v1/notifications`: фильтры `recipient_employee_id?`, `control_group_id?`, `status?` (`active` | `resolved`), `is_read?` (`bool`), `limit`, `offset`; сортировка `status ASC` (`active` выше), `created_at DESC, id DESC`; в ответе также `unread_count` по выборке (или для `recipient_employee_id`).
   - `POST /api/v1/notifications/{notification_id}/read`: проставляет `read_at = now()` (идемпотентно, если уже прочитано — сохраняет исходный `read_at` и возвращает `200`).
   - `POST /api/v1/notifications/read-all`: по `recipient_employee_id` (и опциональному `control_group_id`) массово проставляет `read_at = now()` для непрочитанных записей.

---

## 4. REST API и OpenAPI-контракт

Базовый префикс: `/api/v1`. Новые/расширяемые теги OpenAPI: `control-groups`, `vacation-requests`, `employees`, `collisions`, `notifications`.

### 4.1. Сводная таблица эндпоинтов

| Метод и путь | Тег | Назначение | Параметры / Тело | Коды ответов |
| --- | --- | --- | --- | --- |
| `GET /api/v1/control-groups/{group_id}/gantt` | `control-groups` | Сводка диаграммы Ганта группы за год | Path: `group_id`; Query: `year`, `status[]?` | `200`, `404`, `422` |
| `GET /api/v1/control-groups/{group_id}/collisions` | `collisions` | Коллизии и предупреждения группы за период | Path: `group_id`; Query: `year` \| `date_from+date_to`, `status[]?`, `kind?`, `severity?` | `200`, `404`, `422` |
| `GET /api/v1/collisions` | `collisions` | Сводный список коллизий по всем активным группам | Query: `year` \| `date_from+date_to`, `control_group_id?`, `employee_id?`, `kind?`, `severity?` | `200`, `422` |
| `GET /api/v1/employees/{employee_id}/compliance` | `employees` | Диагностика правил ТК РФ / ЛНД сотрудника за год | Path: `employee_id`; Query: `year` | `200`, `404`, `422` |
| `POST /api/v1/vacation-requests/preview-collisions` | `vacation-requests` | Dry-run проверка коллизий, ТК/ЛНД и `would_block_approve` | Body: `CollisionPreviewRequest` | `200`, `404`, `409`, `422` |
| `POST /api/v1/vacation-requests/{request_id}/approve` | `vacation-requests` | Утверждение заявки (расширено `force: bool = false`) | Path: `request_id`; Body: `VacationRequestApproveDecision` | `200`, `404`, `409`, `422` |
| `POST /api/v1/notifications/collisions` | `notifications` | Инициировать внутренние уведомления по коллизиям | Body: `CollisionNotificationDispatchRequest` | `200`, `404`, `409`, `422` |
| `GET /api/v1/notifications` | `notifications` | Список внутренних уведомлений с фильтрами | Query: `recipient_employee_id?`, `control_group_id?`, `status?`, `is_read?`, `limit`, `offset` | `200`, `422` |
| `POST /api/v1/notifications/{notification_id}/read` | `notifications` | Отметить уведомление прочитанным | Path: `notification_id` | `200`, `404`, `422` |
| `POST /api/v1/notifications/read-all` | `notifications` | Отметить все уведомления сотрудника прочитанными | Body: `NotificationReadAllRequest` | `200`, `404`, `422` |

### 4.2. Основные Pydantic-схемы контракта

```text
CollisionKind = Literal["collision", "no_backup"]
CollisionSeverity = Literal["potential", "confirmed", "warning"]
ComplianceRuleCode = Literal[
  "tk_125_min_14_days",
  "annual_quota_distribution",
  "non_working_days_only",
  "unverified_calendar_years",
  "max_vacation_periods",       # при наличии кампании за год
]
NotificationStatus = Literal["active", "resolved"]

# --- Коллизии ---

CollisionParticipantResponse:
  employee_id: int
  full_name: str
  request_id: int
  request_status: VacationRequestStatus

CollisionIntervalResponse:
  control_group_id: int
  control_group_name: str
  role_id: int
  role_name: str
  role_color: str
  kind: CollisionKind              # "collision" (N >= 2) | "no_backup" (N == 1)
  severity: CollisionSeverity      # "potential" | "confirmed" | "warning"
  start_date: date
  end_date: date
  working_days_count: int
  active_role_members_count: int
  participants: list[CollisionParticipantResponse]

# --- Проверки ТК РФ / ЛНД ---

ComplianceCheckResponse:
  code: ComplianceRuleCode
  status: Literal["ok", "violation", "not_applicable"]
  severity: Literal["info", "warning"]
  message: str
  details: dict[str, Any]          # например: remaining_to_plan, request_ids, unverified_years

EmployeeComplianceResponse:
  employee_id: int
  full_name: str
  is_active: bool
  year: int
  annual_vacation_days: int
  planned_vacation_days_in_year: int
  has_violations: bool
  checks: list[ComplianceCheckResponse]

# --- Диаграмма Ганта ---

GanttVacationBarResponse:
  request_id: int
  start_date: date
  end_date: date
  display_start_date: date
  display_end_date: date
  status: VacationRequestStatus
  calendar_days: int
  vacation_days: int
  excluded_holidays: int
  working_days: int
  unverified_years: list[int]

GanttMemberResponse:
  employee_id: int
  full_name: str
  is_active: bool
  primary_color: str               # цвет роли с минимальным role_id
  roles: list[RoleBriefResponse]   # отсортированы по role_id ASC
  vacations: list[GanttVacationBarResponse]
  compliance: EmployeeComplianceResponse

ControlGroupGanttResponse:
  control_group_id: int
  control_group_name: str
  is_active: bool
  year: int
  statuses: list[VacationRequestStatus]
  members: list[GanttMemberResponse]
  collisions: list[CollisionIntervalResponse]

# --- Approve & Preview ---

VacationRequestApproveDecision:
  reviewer_id: int | None = None
  comment: str | None = None
  force: bool = False

CollisionPreviewRequest:
  employee_id: int
  start_date: date
  end_date: date
  exclude_request_id: int | None = None
  target_status: Literal["pending", "approved"] = "pending"

CollisionPreviewResponse:
  collisions: list[CollisionIntervalResponse]
  would_block_approve: bool
  compliance_by_year: list[EmployeeComplianceResponse]

# --- Уведомления ---

CollisionNotificationDispatchRequest:
  control_group_id: int
  role_id: int | None = None
  date_from: date | None = None
  date_to: date | None = None
  recipient_employee_ids: list[int] | None = None
  sender_employee_id: int | None = None
  message: str | None = None       # max_length=500, stripped -> автотекст если None

CollisionNotificationResponse:
  id: int
  recipient_employee_id: int
  recipient_full_name: str
  sender_employee_id: int | None
  sender_full_name: str | None
  control_group_id: int
  control_group_name: str
  role_id: int
  role_name: str
  role_color: str
  collision_start_date: date
  collision_end_date: date
  severity: Literal["potential", "confirmed"]
  status: NotificationStatus
  message: str
  is_read: bool                    # read_at is not None
  read_at: datetime | None
  resolved_at: datetime | None
  created_at: datetime
  updated_at: datetime

CollisionNotificationDispatchResponse:
  created: int
  updated: int
  skipped: int
  items: list[CollisionNotificationResponse]

CollisionNotificationListResponse:
  items: list[CollisionNotificationResponse]
  total: int
  unread_count: int
  limit: int
  offset: int

NotificationReadAllRequest:
  recipient_employee_id: int
  control_group_id: int | None = None
```

---

## 5. Требования к тестированию

Тесты размещаются в `backend/tests/vacation_collisions_gantt_and_notifications/` (с `__init__.py`), поверх тестовой PostgreSQL и `AsyncClient`, с очисткой таблицы `collision_notifications` между тестами и без моков сервисов/БД.

Обязательные сценарии покрытия:
1. **Коллизии взаимозаменяемости и рабочие дни:**
   - роль с 2 активными сотрудниками: пересечение в рабочие дни → `potential` (с `pending`) и `confirmed` (оба `approved`);
   - пересечение только на Сб–Вс или `holiday` / `day_off` → коллизия не возникает; перенос выходного `working_day` учитывается как рабочий день;
   - склейка двух рабочих отрезков одной коллизии, разделённых выходными/праздниками, в единый непрерывный интервал, и разрыв при изменении `severity` или состава участников;
   - мульти-роль сотрудника в группе: отсутствие учитывается по каждой его роли;
   - роль с 1 активным сотрудником → `no_backup` (`warning`), а не `error`-коллизия;
   - архивные сотрудники и архивные группы исключаются из расчёта покрытия коллизий.
2. **Блокировка `approve` и `preview-collisions`:**
   - `approve` не блокируется при пересечении с чужой `pending`-заявкой (`potential`) и при `no_backup`;
   - `approve` отклоняется с `409 Conflict` при образовании `confirmed`-коллизии с `end_date >= today`, и успешно выполняется при `force: true`;
   - `approve` полностью прошедшей коллизии (`end_date < today`) не блокируется даже при `force: false`;
   - `preview-collisions` корректно предсказывает коллизии, `would_block_approve` и ТК/ЛНД при создании и при переносе (`exclude_request_id`).
3. **Проверки ТК РФ / ЛНД:**
   - ст. 125 ТК РФ (`vacation_days >= 14` в заявке, начинающейся в `year`, пропуск при `annual_vacation_days < 14`);
   - переходящая через границу года заявка: точное распределение списываемых дней по `[year-01-01 .. year-12-31]` для годовой нормы;
   - отпуск целиком в выходные (`working_days = 0`) → предупреждение `non_working_days_only`;
   - наличие `unverified_years` → предупреждение `unverified_calendar_years`.
4. **Диаграмма Ганта:**
   - детерминированный `primary_color` по минимальному `role_id` и сортировка ролей по `role_id ASC`;
   - включение архивных сотрудников только при наличии `approved`-заявок в выбранном году (и без участия в активном покрытии);
   - единое применение фильтра `status=approved` ко всем блокам ответа (полосы, коллизии, ТК/ЛНД);
   - возврат `200` и исторических `approved`-полос с `collisions = []` для архивной `ControlGroup`;
   - корректное обрезание переходящих заявок в `display_start_date`/`display_end_date`.
5. **Уведомления о коллизиях и транзакционный `reconcile`:**
   - отправка по `potential` и `confirmed` `error`-коллизиям, игнорирование `no_backup`, отказ/пропуск для полностью прошедших коллизий (`end_date < today`) и архивных групп/сотрудников (`409`);
   - дедупликация повторной отправки: обновление существующего `active`-уведомления при пересекающемся интервале без создания дубля;
   - автотекст при отсутствии `message`;
   - раздельность `read_at` и `status`: отметка `read` оставляет уведомление `active`, пока конфликт не устранён;
   - транзакционное автозакрытие (`active -> resolved`) при отмене/отклонении/переносе заявки, смене ролей в группе (`PUT`/`DELETE`), архивации сотрудника/группы или добавлении `holiday` на конфликтные дни;
   - обновление `collision_start_date..end_date` у `active`-уведомления при частичном сдвиге отпуска, сохраняющем конфликт.
