# Спецификация модуля «Учётные записи, аутентификация, регистрация и RBAC»

Документ фиксирует архитектуру, схему БД PostgreSQL, правила безопасности и жизненного цикла, матрицу прав доступа (RBAC) для всех эндпоинтов, CLI-инициализацию и REST API контракт (OpenAPI) модуля аутентификации и управления учётными записями.

Связанные документы:
- [GLOSSARY.md](../../GLOSSARY.md) — словарь доменных терминов (**Сотрудник**, **Учётная запись**, **Системная роль**, **Область ответственности**, **Контрольная группа**, **Роль**);
- [0002-employee-role-matrix-model.md](../adr/0002-employee-role-matrix-model.md) — модель сотрудников и контекстной ролевой матрицы;
- [0006-accounts-rbac-and-jwt-auth.md](../adr/0006-accounts-rbac-and-jwt-auth.md) — ADR по модели учётных записей, инвайтам и JWT-аутентификации;
- [employees-and-roles.md](./employees-and-roles.md) — базовая спецификация сотрудников и ролевой матрицы;
- [vacation-requests-and-balances.md](./vacation-requests-and-balances.md) — заявки на отпуск и баланс отпускных дней;
- [vacation-collisions-gantt-and-notifications.md](./vacation-collisions-gantt-and-notifications.md) — коллизии, диаграмма Ганта, правила ТК РФ и уведомления;
- [vacation-schedule-export.md](./vacation-schedule-export.md) — отчёт выгрузки графика отпусков в `.xlsx`.

---

## 1. Границы задачи

### В рамках модуля
- Отдельная модель **Учётной записи** (`accounts`), таблица приглашений (`account_invites`), таблица ротируемых refresh-токенов (`refresh_tokens`) и таблица привязки к контрольным группам **Области ответственности** (`account_scope_groups`) с Alembic-миграциями.
- Вложенная иерархия **Системных ролей**: `admin` ⊃ `manager` ⊃ `employee`.
- Хранение, валидация и REST API **Области ответственности** учётной записи (`responsibility_scope`, `scope_department_id`, `scope_group_ids`).
- Локальная аутентификация по `email + пароль` (`Argon2id`), JSON-выдача короткоживущего `access_token` (JWT `HS256`) и opaque `refresh_token` с ротацией и защитой от повторного использования.
- Регистрация предварительно созданного активного **Сотрудника** по одноразовому `invite_token` (`POST /api/v1/auth/register`) и прямое администрирование учётных записей (`/api/v1/accounts/*`).
- Защита всех существующих бизнес-роутеров зависимостями `get_current_account` / `require_role` и ownership-проверками для `employee` / `manager`, синхронизация блокировки и смены `email` с модулем `employees`.
- Настройки JWT/TTL в `Settings` и CLI-команда `python -m src.cli create-admin` для создания первого администратора.
- Обновление `tests/conftest.py` и интеграционные тесты в `backend/tests/auth/`.

### Вне рамок модуля
- Корпоративный SSO (OIDC, OAuth2, LDAP/AD).
- Отправка писем по SMTP и самовосстановление пароля по email.
- Применение (RBAC-фильтрация данных) **Области ответственности** `manager` в бизнес-роутерах (на текущем этапе поля сохраняются и валидируются, но не ограничивают выборки/операции `manager`).
- Отдельный журнал аудита в БД.

### Новые зависимости (`backend/pyproject.toml`)
- `pyjwt` — кодирование и верификация JWT `access_token` (`HS256`).
- `pwdlib[argon2]` — хэширование и верификация паролей алгоритмом `Argon2id`.

---

## 2. Схема базы данных (PostgreSQL + SQLAlchemy 2.0)

Все временные метки хранятся как `TIMESTAMPTZ` в UTC. Строковые значения `email` нормализуются `.strip().lower()`; пароли не обрезаются `.strip()`.

### 2.1. Enum `SystemRole` и `ResponsibilityScope` (`StrEnum`)

- `SystemRole`: `employee`, `manager`, `admin`. Хранится как `Enum(SystemRole, values_callable=..., native_enum=False, length=20, name="system_role")` (`VARCHAR(20)` с `CHECK`-ограничением). Иерархия вложенности полномочий: `employee` (уровень 1) < `manager` (уровень 2) < `admin` (уровень 3).
- `ResponsibilityScope`: `none`, `all`, `department`, `groups`. Хранится как `Enum(ResponsibilityScope, values_callable=..., native_enum=False, length=20, name="responsibility_scope")` (`VARCHAR(20)` с `CHECK`-ограничением).

### 2.2. Таблица `accounts` (учётные записи)

| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `id` | `INTEGER` | `PRIMARY KEY GENERATED ALWAYS AS IDENTITY` | Суррогатный первичный ключ |
| `employee_id` | `INTEGER` | `NULL`, `REFERENCES employees(id) ON DELETE RESTRICT` | Ссылка на **Сотрудника** (`NULL` допустимо только при `system_role = 'admin'`) |
| `email` | `VARCHAR(255)` | `NOT NULL`, `CHECK (btrim(email) <> '')` | Логин (нормализованный email в нижнем регистре) |
| `password_hash` | `VARCHAR(255)` | `NOT NULL`, `CHECK (btrim(password_hash) <> '')` | Хэш пароля `Argon2id` |
| `system_role` | `VARCHAR(20)` | `NOT NULL`, `CHECK (system_role IN ('employee', 'manager', 'admin'))` | **Системная роль** учётной записи |
| `is_active` | `BOOLEAN` | `NOT NULL`, `DEFAULT true` | Признак активной учётной записи (`false` — заблокирована) |
| `responsibility_scope` | `VARCHAR(20)` | `NOT NULL`, `DEFAULT 'none'`, `CHECK (responsibility_scope IN ('none', 'all', 'department', 'groups'))` | Тип **Области ответственности** учётной записи |
| `scope_department_id` | `INTEGER` | `NULL`, `REFERENCES departments(id) ON DELETE RESTRICT` | Ссылка на **Подразделение** (заполнена строго при `responsibility_scope = 'department'`) |
| `last_login_at` | `TIMESTAMPTZ` | `NULL` | Момент последнего успешного входа / регистрации |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время создания |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время последнего обновления |

**Ограничения и индексы:**
- `ck_accounts_non_admin_requires_employee`: `CHECK (system_role = 'admin' OR employee_id IS NOT NULL)` — гарантирует, что учётные записи `employee` и `manager` всегда привязаны к **Сотруднику**.
- `ck_accounts_scope_department_consistency`: `CHECK ((responsibility_scope = 'department' AND scope_department_id IS NOT NULL) OR (responsibility_scope <> 'department' AND scope_department_id IS NULL))`.
- `ck_accounts_role_scope_consistency`: `CHECK ((system_role = 'employee' AND responsibility_scope = 'none') OR (system_role = 'admin' AND responsibility_scope = 'all') OR (system_role = 'manager' AND responsibility_scope IN ('all', 'department', 'groups')))`.
- `uq_accounts_lower_email`: `UNIQUE INDEX ON accounts (LOWER(email))` — регистронезависимая уникальность логина.
- `uq_accounts_employee_id`: `UNIQUE INDEX ON accounts (employee_id) WHERE employee_id IS NOT NULL` — не более одной учётной записи на одного **Сотрудника**.
- `ix_accounts_role_active`: `INDEX ON accounts (system_role, is_active, id)` — ускорение фильтрации и проверки числа активных администраторов.
- `ix_accounts_scope_department_id`: `INDEX ON accounts (scope_department_id) WHERE scope_department_id IS NOT NULL` — ускорение проверки ссылок при удалении подразделения.

### 2.2a. Таблица `account_scope_groups` (привязка области ответственности к контрольным группам)

| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `account_id` | `INTEGER` | `PK`, `REFERENCES accounts(id) ON DELETE CASCADE` | **Учётная запись** |
| `control_group_id` | `INTEGER` | `PK`, `REFERENCES control_groups(id) ON DELETE RESTRICT` | **Контрольная группа** |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время привязки |

**Ограничения и индексы:**
- Составной первичный ключ `(account_id, control_group_id)`.
- `ix_account_scope_groups_control_group_id`: `INDEX ON account_scope_groups (control_group_id)`.
- В ORM связь `Account.scope_groups` загружается **явно** через `selectinload` (либо `db.refresh(..., attribute_names=["scope_groups"])` в `GET /api/v1/auth/me`), без глобального `lazy="selectin"`, чтобы не добавлять лишний `SELECT` на каждый защищённый запрос в `get_current_account`.

### 2.3. Таблица `account_invites` (одноразовые приглашения на регистрацию)

| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `id` | `INTEGER` | `PRIMARY KEY GENERATED ALWAYS AS IDENTITY` | Суррогатный первичный ключ |
| `employee_id` | `INTEGER` | `NOT NULL`, `REFERENCES employees(id) ON DELETE RESTRICT` | Приглашаемый **Сотрудник** |
| `system_role` | `VARCHAR(20)` | `NOT NULL`, `CHECK (system_role IN ('employee', 'manager', 'admin'))` | Назначаемая при регистрации **Системная роль** |
| `responsibility_scope` | `VARCHAR(20)` | `NOT NULL`, `DEFAULT 'none'`, `CHECK (responsibility_scope IN ('none', 'all', 'department', 'groups'))` | Назначаемый при регистрации тип **Области ответственности** |
| `scope_department_id` | `INTEGER` | `NULL`, `REFERENCES departments(id) ON DELETE RESTRICT` | Ссылка на **Подразделение** (строго при `responsibility_scope = 'department'`) |
| `token_hash` | `VARCHAR(64)` | `NOT NULL`, `CHECK (btrim(token_hash) <> '')` | SHA-256 hex-хэш одноразового `invite_token` |
| `created_by_account_id` | `INTEGER` | `NULL`, `REFERENCES accounts(id) ON DELETE SET NULL` | Администратор, выпустивший приглашение |
| `expires_at` | `TIMESTAMPTZ` | `NOT NULL` | Момент истечения срока действия |
| `used_at` | `TIMESTAMPTZ` | `NULL` | Момент погашения при регистрации |
| `revoked_at` | `TIMESTAMPTZ` | `NULL` | Момент отзыва (вручную или при перевыпуске/архивации) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время создания |

**Ограничения и индексы:**
- `ck_account_invites_scope_department_consistency` и `ck_account_invites_role_scope_consistency` — те же инварианты, что и у `accounts`.
- `uq_account_invites_token_hash`: `UNIQUE INDEX ON account_invites (token_hash)`.
- `ix_account_invites_employee_pending`: `INDEX ON account_invites (employee_id, expires_at) WHERE used_at IS NULL AND revoked_at IS NULL`.
- `ix_account_invites_scope_department_id`: `INDEX ON account_invites (scope_department_id) WHERE scope_department_id IS NOT NULL`.

### 2.3a. Таблица `account_invite_scope_groups` (привязка приглашения к контрольным группам)

| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `invite_id` | `INTEGER` | `PK`, `REFERENCES account_invites(id) ON DELETE CASCADE` | Приглашение |
| `control_group_id` | `INTEGER` | `PK`, `REFERENCES control_groups(id) ON DELETE RESTRICT` | **Контрольная группа** |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время привязки |

**Ограничения и индексы:**
- Составной первичный ключ `(invite_id, control_group_id)`.
- `ix_account_invite_scope_groups_control_group_id`: `INDEX ON account_invite_scope_groups (control_group_id)`.

### 2.4. Таблица `refresh_tokens` (сессии обновления токенов)

| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `id` | `INTEGER` | `PRIMARY KEY GENERATED ALWAYS AS IDENTITY` | Суррогатный первичный ключ |
| `account_id` | `INTEGER` | `NOT NULL`, `REFERENCES accounts(id) ON DELETE CASCADE` | Владелец refresh-токена |
| `token_hash` | `VARCHAR(64)` | `NOT NULL`, `CHECK (btrim(token_hash) <> '')` | SHA-256 hex-хэш opaque refresh-токена |
| `expires_at` | `TIMESTAMPTZ` | `NOT NULL` | Срок истечения токена |
| `revoked_at` | `TIMESTAMPTZ` | `NULL` | Момент отзыва или ротации |
| `replaced_by_token_id` | `INTEGER` | `NULL`, `REFERENCES refresh_tokens(id) ON DELETE SET NULL` | Ссылка на новый токен при ротации |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время выпуска |

**Ограничения и индексы:**
- `uq_refresh_tokens_token_hash`: `UNIQUE INDEX ON refresh_tokens (token_hash)`.
- `ix_refresh_tokens_account_active`: `INDEX ON refresh_tokens (account_id, expires_at) WHERE revoked_at IS NULL`.

---

## 3. Бизнес-правила, безопасность и жизненный цикл

### 3.1. Пароли и криптография
- Минимальная длина пароля — `8` символов, максимальная — `128` символов; пароль не должен состоять только из пробельных символов (`password.strip() == ""` → `422`).
- Хэширование паролей — `Argon2id` (`pwdlib[argon2]`).
- `access_token`: JWT (`HS256`, подпись `settings.jwt_secret_key`), TTL по умолчанию `15` минут. Обязательные claims: `sub` (строковый `account.id`), `role` (`system_role`), `type` (`"access"`), `iat`, `exp`, `jti`.
- `refresh_token`: криптостойкая случайная строка (`secrets.token_urlsafe(48)`), TTL по умолчанию `30` дней; в БД хранится только `SHA-256` hex-хэш.
- `invite_token`: криптостойкая случайная строка (`secrets.token_urlsafe(32)`), TTL по умолчанию `168` часов (7 суток); в БД хранится только `SHA-256` hex-хэш; сырой токен возвращается один раз в ответе создания приглашения.

### 3.2. Валидация `access_token` (`get_current_account`)
- Используется схема безопасности `HTTPBearer(auto_error=False)` (удобная интеграция со Swagger `/docs` и `Authorization: Bearer <token>`).
- Отсутствующий, некорректный, истёкший JWT, JWT с `type != "access"` или нечисловым `sub` → `401 Unauthorized` с заголовком `WWW-Authenticate: Bearer`.
- После проверки подписи и срока действия выполняется lookup в БД (`Account` + при `employee_id IS NOT NULL` проверка связанного `Employee`):
  - если `account` не найден или `account.is_active == False` → `401 Unauthorized`;
  - если `account.employee_id is not None` и `employee.is_active == False` → `401 Unauthorized`.
- Таким образом, блокировка учётной записи, смена `system_role` и архивация сотрудника вступают в силу **мгновенно** для всех последующих запросов.

### 3.3. Вход, обновление и выход (`/api/v1/auth/*`)
- **Вход (`POST /api/v1/auth/login`):**
  - Принимает JSON `{ "email": ..., "password": ... }` (`email` нормализуется `.strip().lower()`).
  - Ищет `Account` по `LOWER(email)`. Если запись не найдена или пароль неверен → `401 Unauthorized` с нейтральным сообщением («Неверный email или пароль»).
  - Если `account.is_active == False` или привязанный `Employee.is_active == False` → `403 Forbidden` (или отказ в доступе без выдачи токенов).
  - Обновляет `last_login_at = now()`, создаёт запись в `refresh_tokens`, возвращает `AuthTokenResponse` (`access_token`, `refresh_token`, `token_type="bearer"`, `expires_in`, `account`).
- **Обновление токенов (`POST /api/v1/auth/refresh`):**
  - Вычисляет `SHA-256` переданного `refresh_token`, блокирует строку в `refresh_tokens` (`SELECT ... FOR UPDATE`).
  - Если токен не найден или `expires_at <= now()` → `401 Unauthorized`.
  - **Детекция повторного использования (reuse detection):** если `revoked_at IS NOT NULL`, немедленно отзывает **все** активные `refresh_tokens` данного `account_id` (`revoked_at = now()`), фиксирует транзакцию и возвращает `401 Unauthorized`.
  - Проверяет активность `account` и (при наличии) `employee`; при неактивности отзывает токен и возвращает `401 Unauthorized`.
  - Иначе проставляет старому токену `revoked_at = now()`, создаёт новый `refresh_token`, связывает `replaced_by_token_id`, возвращает новую пару токенов и актуальный профиль `account`.
- **Выход (`POST /api/v1/auth/logout` и `POST /api/v1/auth/logout-all`):**
  - `POST /api/v1/auth/logout` принимает `{ "refresh_token": ... }` (без требования свежего `access_token`): если токен найден и не отозван, проставляет `revoked_at = now()`; операция идемпотентна для уже отозванного или несуществующего токена и возвращает `204 No Content`.
  - `POST /api/v1/auth/logout-all` требует валидный `access_token`, отзывает все активные `refresh_tokens` текущей учётной записи и возвращает `204 No Content`.
- **Смена собственного пароля (`POST /api/v1/auth/change-password`):**
  - Требует валидный `access_token`, проверяет `current_password` (`401` / `400` — точнее `400 Bad Request` или `401`? Фиксируем `400 Bad Request`, чтобы клиент отличал неверный текущий пароль от протухшей сессии `401`), сохраняет новый `Argon2id`-хэш и отзывает все активные `refresh_tokens` текущей учётной записи (кроме необходимости — пользователь перелогинится или обновит сессию).

### 3.4. Приглашения и регистрация сотрудника
- **Выпуск приглашения (`POST /api/v1/accounts/invites`, только `admin`):**
  - Принимает `employee_id` и `system_role` (по умолчанию `employee`).
  - Проверяет существование `Employee` (`404 Not Found`), его активность `employee.is_active == True` (`409 Conflict`), отсутствие существующей `Account` с этим `employee_id` (`409 Conflict`) и отсутствие конфликта `LOWER(employee.email)` в `accounts` (`409 Conflict`).
  - В той же транзакции под блокировкой строки `Employee` (`SELECT ... FOR UPDATE`) отзывает (`revoked_at = now()`) все предыдущие неиспользованные и неотозванные приглашения этого сотрудника, создаёт новое приглашение с TTL `settings.invite_token_expire_hours` (168 ч) и возвращает карточку приглашения вместе с одноразовым `invite_token`.
- **Регистрация по приглашению (`POST /api/v1/auth/register`):**
  - Принимает `{ "invite_token": ..., "password": ... }`.
  - Блокирует строку `account_invites` по `SHA-256(invite_token)` (`FOR UPDATE`).
  - Если приглашение не найдено, отозвано (`revoked_at IS NOT NULL`) или истекло (`expires_at <= now()`) → `400 Bad Request`.
  - Если приглашение уже погашено (`used_at IS NOT NULL`) → `409 Conflict`.
  - Блокирует связанного `Employee` (`FOR UPDATE`): если `employee.is_active == False` или для `employee_id` / `LOWER(employee.email)` уже создана учётная запись → `409 Conflict`.
  - Создаёт активную `Account` (`email = employee.email.lower()`, `system_role = invite.system_role`, `responsibility_scope = invite.responsibility_scope`, `scope_department_id = invite.scope_department_id`, копия `invite.scope_groups`, `employee_id = employee.id`, `is_active = True`, `last_login_at = now()`), проставляет `invite.used_at = now()`, выпускает `access_token` и `refresh_token` и возвращает `201 Created` (`AuthTokenResponse`).

### 3.5. Администрирование учётных записей и инварианты защиты
- **Прямое создание учётной записи (`POST /api/v1/accounts`, только `admin`):**
  - Поддерживает два режима:
    1. Привязка к сотруднику (`employee_id != None`): `Employee` должен существовать (`404`), быть активным (`409`), не иметь другой учётной записи (`409`); `email` берётся из `employee.email.lower()` (если `email` дополнительно передан в теле и отличается от `employee.email` → `422`), при наличии ожидающих приглашений этого сотрудника они отзываются.
    2. Технический администратор (`employee_id is None`): допустимо только при `system_role == "admin"` (иначе `422`); `email` обязателен в теле запроса (`422` если пустой/отсутствует).
  - При конфликте `LOWER(email)` в `accounts` → `409 Conflict`.
- **Обновление учётной записи (`PATCH /api/v1/accounts/{account_id}`, только `admin`):**
  - Единое правило согласованности `system_role <-> responsibility_scope` действует для `POST /api/v1/accounts`, `POST /api/v1/accounts/invites` и `PATCH /api/v1/accounts/{account_id}` (и продублировано CHECK-ограничениями в БД `ck_accounts_role_scope_consistency` и `ck_account_invites_role_scope_consistency`):
    - `employee` — всегда `none` (`scope_department_id = null`, `scope_group_ids = []`). Явная передача иной области или непустых ссылок → `422`.
    - `admin` — всегда `all` (`scope_department_id = null`, `scope_group_ids = []`). Явная передача иной области или непустых ссылок → `422`.
    - `manager` — только `all`, `department` или `groups`. При `POST /api/v1/accounts` и `POST /api/v1/accounts/invites` область для `manager` обязательна (отсутствие или `none` → `422`).
  - При `PATCH` смена роли на `employee`/`admin` без явного указания несовместимой области автоматически переводит её в `none`/`all` с очисткой ссылок. При `PATCH` только `is_active` (без смены `system_role` и без полей области) существующая область сохраняется без повторной проверки активности ссылок, чтобы можно было заблокировать `manager` с архивным подразделением/группой.
  - Поле `responsibility_scope = null` запрещено (`422`); при `responsibility_scope = 'department'` обязателен `scope_department_id` (`422`), подразделение должно существовать (`404`) и быть активным (`409`), `scope_group_ids` очищается.
  - При `responsibility_scope = 'groups'` обязателен непустой список `scope_group_ids` (`422`, идентификаторы `>= 1`, дубликаты дедуплицируются, список возвращается отсортированным), все группы должны существовать (`404`) и быть активными (`409`), `scope_department_id` очищается.
  - Проверка активности подразделения и контрольных групп выполняется под блокировкой `FOR SHARE` (для групп — в порядке `id ASC`).
  - **Важно:** на текущем этапе `responsibility_scope` используется только для хранения, отображения и настройки в разделе A11 и **не** ограничивает фактический доступ `manager` в бизнес-роутерах.
  - **Запрет блокировки/понижения самого себя:** если `account_id == current_account.id` и передаётся `is_active = false` либо понижение `system_role` ниже `admin` → `409 Conflict`.
  - **Запрет блокировки/понижения последнего активного `admin`:** при блокировке активного `admin` или смене его роли на `employee`/`manager` выполняется блокирующая проверка активных администраторов (`SELECT id FROM accounts WHERE system_role = 'admin' AND is_active = true FOR UPDATE`); если он последний → `409 Conflict`.
  - Попытка понизить `system_role` у технического администратора без `employee_id` (`employee_id IS NULL`) до `employee` или `manager` → `409 Conflict` / `422` (согласно инварианту БД `ck_accounts_non_admin_requires_employee`; фиксируем `409 Conflict` с пояснением о необходимости привязки к сотруднику).
  - Попытка разблокировать (`is_active = true`) учётную запись, привязанную к архивному `Employee` (`employee.is_active == false`) → `409 Conflict`.
  - При установке `is_active = false` все активные `refresh_tokens` этой учётной записи немедленно отзываются (`revoked_at = now()`).
- **Сброс пароля администратором (`POST /api/v1/accounts/{account_id}/reset-password`, только `admin`):**
  - Задаёт новый `password_hash` и отзывает все активные `refresh_tokens` целевой учётной записи.

### 3.6. Синхронизация с модулем `employees`
- При архивации сотрудника (`DELETE /api/v1/employees/{employee_id}` или `PATCH /api/v1/employees/{employee_id}` с `is_active = false`) в той же транзакции:
  - если у сотрудника есть учётная запись, ей устанавливается `is_active = false` и отзываются все её активные `refresh_tokens`;
  - все неиспользованные приглашения (`account_invites`) сотрудника отзываются (`revoked_at = now()`).
- При последующей реактивации сотрудника (`PATCH /api/v1/employees/{employee_id}` с `is_active = true`) учётная запись **не** разблокируется автоматически — администратор должен включить её явно через `PATCH /api/v1/accounts/{account_id}`.
- При изменении `Employee.email` (`PATCH /api/v1/employees/{employee_id}`) связанная `accounts.email` синхронизируется с новым нормализованным адресом в той же транзакции; при конфликте уникальности `LOWER(email)` в `accounts` (например, с техническим администратором без `employee_id`) транзакция откатывается и возвращается `409 Conflict`.

---

## 4. Матрица прав доступа (RBAC) и правила ownership

Обозначения минимальной **Системной роли** (с учётом вложенности `admin ⊃ manager ⊃ employee`):
- `Public` — токен не требуется;
- `Auth` — любая активная учётная запись (`employee`, `manager`, `admin`);
- `Manager+` — `manager` или `admin`;
- `Admin` — только `admin`.

При недостаточной системной роли или нарушении ownership возвращается `403 Forbidden`. При отсутствии/невалидности токена — `401 Unauthorized`.

### 4.1. Новые эндпоинты (`auth` и `accounts`)

| Эндпоинт | Доступ | Примечания / Ownership |
| --- | --- | --- |
| `POST /api/v1/auth/register` | `Public` | По одноразовому `invite_token` |
| `POST /api/v1/auth/login` | `Public` | Возвращает `access_token` + `refresh_token` + `account` |
| `POST /api/v1/auth/refresh` | `Public` | По `refresh_token` с ротацией и reuse-защитой |
| `POST /api/v1/auth/logout` | `Public` | Идемпотентный отзыв переданного `refresh_token` |
| `POST /api/v1/auth/logout-all` | `Auth` | Отзыв всех refresh-токенов текущей учётной записи |
| `GET /api/v1/auth/me` | `Auth` | Профиль текущей учётной записи и `employee_id` |
| `POST /api/v1/auth/change-password` | `Auth` | Смена собственного пароля с отзывом активных refresh-токенов |
| `GET /api/v1/accounts`, `GET /api/v1/accounts/{id}` | `Admin` | Просмотр учётных записей |
| `POST /api/v1/accounts`, `PATCH /api/v1/accounts/{id}` | `Admin` | Создание и изменение роли/статуса (кроме себя и последнего `admin`) |
| `POST /api/v1/accounts/{id}/reset-password` | `Admin` | Сброс пароля и отзыв сессий |
| `GET /api/v1/accounts/invites`, `POST /api/v1/accounts/invites`, `DELETE /api/v1/accounts/invites/{id}` | `Admin` | Управление приглашениями |

### 4.2. Существующие бизнес-роутеры (сводная матрица)

| Группа / Эндпоинт | Доступ | Ownership и автоподстановка актора |
| --- | --- | --- |
| `GET /health`, `GET /health/db` | `Public` | — |
| `GET /api/v1/calendar`, `GET /api/v1/calendar/days/{day_date}` | `Auth` | Общее чтение производственного календаря |
| `POST /api/v1/calendar/import`, `DELETE /api/v1/calendar/years/{year}`, `POST/PATCH/DELETE /api/v1/calendar/days...` | `Admin` | Управление производственным календарём и днями-исключениями |
| `POST /api/v1/vacations/calculate` | `Auth` | Stateless-калькулятор |
| `GET /api/v1/roles`, `GET /api/v1/roles/{role_id}` | `Auth` | Общее чтение справочника ролей |
| `POST/PATCH/DELETE /api/v1/roles...` | `Admin` | Управление справочником ролей |
| `GET /api/v1/employees`, `GET /api/v1/employees/{employee_id}` | `Auth` | Чтение списка и карточки сотрудника |
| `POST/PATCH/DELETE /api/v1/employees...` | `Admin` | Управление сотрудниками + синхронизация `accounts` |
| `GET /api/v1/control-groups`, `GET /api/v1/control-groups/{group_id}`, `GET /api/v1/control-groups/{group_id}/gantt` | `Auth` | Чтение групп и диаграммы Ганта |
| `POST/PATCH/DELETE /api/v1/control-groups...`, `PUT/DELETE /api/v1/control-groups/{id}/members/{emp_id}...` | `Admin` | Управление группами и ролевой матрицей |
| `GET /api/v1/vacation-balances` | `Manager+` | Массовая сводка балансов всех сотрудников |
| `POST /api/v1/vacation-balances/accrue-year`, `POST /api/v1/employees/{id}/vacation-balance/accrual`, `POST /api/v1/employees/{id}/vacation-balance/adjustments` | `Admin` | `created_by_employee_id`: при `employee_id != None` у вызывающего и пустом значении подставляется автоматически; `admin` может передавать явно или оставлять `None` |
| `GET /api/v1/employees/{employee_id}/vacation-balance`, `GET /api/v1/employees/{employee_id}/vacation-balance/entries`, `GET /api/v1/employees/{employee_id}/compliance` | `Auth` | `employee` может запрашивать **только** свой `employee_id` (`403` на чужой); `manager`/`admin` — любого |
| `GET /api/v1/vacation-requests` | `Auth` | `employee` видит **только** свои заявки (при передаче чужого `employee_id` в query — `403`, при отсутствии `employee_id` — принудительно фильтруется по `current_account.employee_id`); `manager`/`admin` — все и любой фильтр |
| `POST /api/v1/vacation-requests` | `Auth` | `employee` может создавать только для своего `employee_id` (`403` при чужом); `manager`/`admin` — для любого |
| `POST /api/v1/vacation-requests/preview-collisions` | `Auth` | `employee` может вызывать только для своего `employee_id` (`403` при чужом); `manager`/`admin` — для любого |
| `GET /api/v1/vacation-requests/{request_id}`, `PATCH /api/v1/vacation-requests/{request_id}` | `Auth` | `employee` — только по своей заявке (`403` на чужую); `manager`/`admin` — любую |
| `POST /api/v1/vacation-requests/{request_id}/cancel` | `Auth` | `employee` — только свою заявку (`pending` и `approved`), `actor_employee_id` если не передан — подставляется, если чужой — `403`. `manager` — любую, но `actor_employee_id` не может быть чужим (`403` при подмене; при отсутствии подставляется свой). `admin` — любую с произвольным `actor_employee_id` |
| `POST /api/v1/vacation-requests/{request_id}/approve`, `POST /api/v1/vacation-requests/{request_id}/reject` | `Manager+` | `manager`: если `reviewer_id` не передан, подставляется `current_account.employee_id` (срабатывает защита от самосогласования `reviewer_id == employee_id`); передача чужого `reviewer_id` → `403`. `admin`: при отсутствии и наличии `employee_id` подставляется свой, либо может явно передать/оставить `None` |
| `GET /api/v1/collisions`, `GET /api/v1/control-groups/{group_id}/collisions` | `Manager+` | Аналитика коллизий по группам |
| `GET /api/v1/notifications` | `Auth` | `employee`: может смотреть **только** свои уведомления (чужой `recipient_employee_id` → `403`, при отсутствии фильтра — принудительно `current_account.employee_id`). `manager`/`admin` — любые |
| `POST /api/v1/notifications/collisions` | `Manager+` | `manager`: если `sender_employee_id` не передан, подставляется `current_account.employee_id`, передача чужого → `403`; `admin` — произвольный `sender_employee_id` или `None` |
| `POST /api/v1/notifications/read-all` | `Auth` | `employee`: только свой `recipient_employee_id` (`403` на чужой); `manager`/`admin` — любой |
| `POST /api/v1/notifications/{notification_id}/read` | `Auth` | `employee`: только уведомление, где `recipient_employee_id == current_account.employee_id` (`403` на чужое); `manager`/`admin` — любое |
| `GET /api/v1/reports/vacation-schedule.xlsx` | `Manager+` | Выгрузка графика отпусков для 1С |

*(Примечание: для учёта edge-case, когда у `manager` по ошибке данных нет `employee_id`, DB-инвариант `ck_accounts_non_admin_requires_employee` гарантирует наличие `employee_id` у всех `employee` и `manager`; при отсутствии `employee_id` у технического `admin` автоподстановка оставляет поле `None`.)*

---

## 5. Конфигурация и CLI

### 5.1. Настройки (`backend/src/config.py` и `backend/.env.example`)
В `Settings` добавляются:
- `jwt_secret_key: str = "dev-insecure-jwt-secret-change-me-in-production-32bytes"` (валидатор `min_length=32`);
- `access_token_expire_minutes: int = 15` (`>= 1`);
- `refresh_token_expire_days: int = 30` (`>= 1`);
- `invite_token_expire_hours: int = 168` (`>= 1`).

В `backend/.env.example` добавляются соответствующие переменные с комментарием о необходимости замены `JWT_SECRET_KEY` в production.

### 5.2. CLI-инициализация первого администратора
Модуль `backend/src/cli.py` с точкой входа `uv run python -m src.cli create-admin`:
- Аргументы: `--email` (обязателен), `--password` (если не передан — безопасный интерактивный ввод через `getpass.getpass` с подтверждением), `--employee-id` (опционален).
- Валидирует `email`, политику пароля (8..128 символов), при указании `--employee-id` проверяет существование и активность сотрудника.
- При конфликте `email` или `employee_id` завершается с ненулевым кодом выхода и понятным сообщением в `stderr`.
- Создаёт активную запись `Account(system_role=SystemRole.ADMIN, is_active=True)` и выводит сводку созданной учётной записи.

---

## 6. REST API и Pydantic-контракт

Теги OpenAPI: `auth`, `accounts`. Базовый префикс: `/api/v1`.

### 6.1. Сводная таблица эндпоинтов

| Метод и путь | Тег | Назначение | Параметры / Тело | Коды ответов |
| --- | --- | --- | --- | --- |
| `POST /api/v1/auth/register` | `auth` | Регистрация по invite-токену и автовход | Body: `AuthRegisterRequest` | `201`, `400`, `409`, `422` |
| `POST /api/v1/auth/login` | `auth` | Вход по email и паролю | Body: `AuthLoginRequest` | `200`, `401`, `403`, `422` |
| `POST /api/v1/auth/refresh` | `auth` | Обновление пары токенов с ротацией | Body: `AuthRefreshRequest` | `200`, `401`, `422` |
| `POST /api/v1/auth/logout` | `auth` | Отзыв переданного refresh-токена | Body: `AuthLogoutRequest` | `204`, `422` |
| `POST /api/v1/auth/logout-all` | `auth` | Отзыв всех refresh-токенов текущей УЗ | Bearer | `204`, `401` |
| `GET /api/v1/auth/me` | `auth` | Профиль текущей учётной записи | Bearer | `200`, `401` |
| `POST /api/v1/auth/change-password` | `auth` | Смена собственного пароля | Bearer; Body: `AuthChangePasswordRequest` | `204`, `400`, `401`, `422` |
| `GET /api/v1/accounts` | `accounts` | Список учётных записей | Bearer (`admin`); Query: `employee_id`, `system_role`, `is_active`, `q`, `limit`, `offset` | `200`, `401`, `403`, `422` |
| `GET /api/v1/accounts/{account_id}` | `accounts` | Карточка учётной записи | Bearer (`admin`); Path: `account_id` | `200`, `401`, `403`, `404`, `422` |
| `POST /api/v1/accounts` | `accounts` | Прямое создание учётной записи | Bearer (`admin`); Body: `AccountCreate` | `201`, `401`, `403`, `404`, `409`, `422` |
| `PATCH /api/v1/accounts/{account_id}` | `accounts` | Изменение системной роли / блокировки | Bearer (`admin`); Body: `AccountUpdate` | `200`, `401`, `403`, `404`, `409`, `422` |
| `POST /api/v1/accounts/{account_id}/reset-password` | `accounts` | Сброс пароля учётной записи | Bearer (`admin`); Body: `AccountResetPasswordRequest` | `204`, `401`, `403`, `404`, `422` |
| `GET /api/v1/accounts/invites` | `accounts` | Список приглашений (с фильтром по статусу/сотруднику) | Bearer (`admin`); Query: `employee_id`, `status`, `limit`, `offset` | `200`, `401`, `403`, `422` |
| `POST /api/v1/accounts/invites` | `accounts` | Выпуск одноразового invite-токена для сотрудника | Bearer (`admin`); Body: `AccountInviteCreate` | `201`, `401`, `403`, `404`, `409`, `422` |
| `DELETE /api/v1/accounts/invites/{invite_id}` | `accounts` | Отзыв активного приглашения | Bearer (`admin`); Path: `invite_id` | `204`, `401`, `403`, `404`, `422` |

### 6.2. Pydantic-схемы

```text
SystemRole = Literal["employee", "manager", "admin"]
ResponsibilityScope = Literal["none", "all", "department", "groups"]
InviteStatusFilter = Literal["pending", "used", "revoked", "expired", "all"]

AccountResponse:
  id: int
  employee_id: int | None
  employee_full_name: str | None
  email: str
  system_role: SystemRole
  is_active: bool
  responsibility_scope: ResponsibilityScope
  scope_department_id: int | None
  scope_group_ids: list[int]
  last_login_at: datetime | None
  created_at: datetime
  updated_at: datetime

AccountListResponse:
  items: list[AccountResponse]
  total: int
  limit: int
  offset: int

AuthTokenResponse:
  access_token: str
  refresh_token: str
  token_type: Literal["bearer"] = "bearer"
  expires_in: int                     # TTL access_token в секундах
  account: AccountResponse

AuthRegisterRequest:
  invite_token: str (min_length=1, stripped)
  password: str (min_length=8, max_length=128, non-whitespace)

AuthLoginRequest:
  email: EmailStr (max_length=255, normalized lowercase)
  password: str (min_length=1, max_length=128)

AuthRefreshRequest:
  refresh_token: str (min_length=1, stripped)

AuthLogoutRequest:
  refresh_token: str (min_length=1, stripped)

AuthChangePasswordRequest:
  current_password: str (min_length=1, max_length=128)
  new_password: str (min_length=8, max_length=128, non-whitespace)

AccountCreate:
  employee_id: StrictInt | None = Field(default=None, ge=1)
  email: EmailStr | None = Field(default=None, max_length=255)
  password: str (min_length=8, max_length=128, non-whitespace)
  system_role: SystemRole = "employee"
  responsibility_scope: ResponsibilityScope | None = None
  scope_department_id: StrictInt | None = Field(default=None, ge=1)
  scope_group_ids: list[StrictInt] | None = None

AccountUpdate:
  system_role: SystemRole | None = None
  is_active: bool | None = None
  responsibility_scope: ResponsibilityScope | None = None
  scope_department_id: StrictInt | None = Field(default=None, ge=1)
  scope_group_ids: list[StrictInt] | None = None

AccountResetPasswordRequest:
  new_password: str (min_length=8, max_length=128, non-whitespace)

AccountInviteCreate:
  employee_id: StrictInt = Field(ge=1)
  system_role: SystemRole = "employee"
  responsibility_scope: ResponsibilityScope | None = None
  scope_department_id: StrictInt | None = Field(default=None, ge=1)
  scope_group_ids: list[StrictInt] | None = None

AccountInviteResponse:
  id: int
  employee_id: int
  employee_full_name: str
  employee_email: str
  system_role: SystemRole
  responsibility_scope: ResponsibilityScope
  scope_department_id: int | None
  scope_group_ids: list[int]
  status: Literal["pending", "used", "revoked", "expired"]
  created_by_account_id: int | None
  expires_at: datetime
  used_at: datetime | None
  revoked_at: datetime | None
  created_at: datetime

AccountInviteCreatedResponse(AccountInviteResponse):
  invite_token: str                   # Сырой токен, возвращается только при создании

AccountInviteListResponse:
  items: list[AccountInviteResponse]
  total: int
  limit: int
  offset: int
```

*(Примечание: маршруты `/api/v1/accounts/invites` регистрируются в роутере до динамического пути `/api/v1/accounts/{account_id}`, чтобы строка `"invites"` не парсилась как `account_id`. В `GET /api/v1/accounts` опциональный фильтр `employee_id` (`ge=1`, иначе `422`) комбинируется по `AND` с `system_role`, `is_active` и `q`; при отсутствии учётной записи или несуществующем `employee_id` возвращается `200` с `items: []`, `total: 0` — симметрично `GET /api/v1/accounts/invites?employee_id=...`.)*

---

## 7. Требования к тестированию

- В `backend/tests/conftest.py`:
  - `TRUNCATE TABLE` дополняется `account_invite_scope_groups, account_scope_groups, refresh_tokens, account_invites, accounts`;
  - базовая фикстура `client` по умолчанию создаёт технического администратора в БД и подставляет заголовок `Authorization: Bearer <admin_token>`, обеспечивая обратную совместимость всех существующих функциональных тестов;
  - добавляются отдельные фикстуры для тестирования без прав или с другими системными ролями (`anon_client`, фабрики/фикстуры авторизованных клиентов `employee` и `manager`, привязанных к конкретным `Employee`).
- Новая папка тестов `backend/tests/auth/` (с обязательным `__init__.py`) проверяет через `AsyncClient` поверх реальной тестовой PostgreSQL:
  - **Invite + регистрация:** выпуск инвайта, перевыпуск с отзывом старого, отзыв через `DELETE`, ошибки для несуществующего/архивного сотрудника и сотрудника с уже созданной учётной записью (`404`/`409`), успешная регистрация (`201` + валидные токены), отклонение повторного использования (`409`), истёкшего/отозванного/невалидного токена (`400`), отказ при архивации сотрудника до момента регистрации (`409`);
  - **Логин, `/me`, refresh, logout, смена пароля:** верный/неверный пароль (`200`/`401`), вход заблокированного аккаунта или архивного сотрудника (`403`), ротация `refresh_token`, reuse detection (отзыв всех сессий при повторном использовании ротированного `refresh_token`), `logout` и `logout-all`, `change-password` с проверкой `current_password` и отзывом старых refresh-токенов, мгновенный отказ `401` по живому `access_token` после блокировки или архивации;
  - **Администрирование `/accounts` и CLI:** `POST /accounts` для сотрудника и технического `admin`, защита от создания `employee`/`manager` без `employee_id`, запрет блокировки/понижения самого себя и последнего активного `admin` (`409`), запрет разблокировки аккаунта архивного сотрудника (`409`), `reset-password` с отзывом сессий, валидация и сохранение области ответственности (`responsibility_scope`, `scope_department_id`, `scope_group_ids`, `404`/`409`/`422`, очистка несвязанных ссылок, `DELETE /departments/{id}` → `409` при наличии привязки), синхронизация `Employee.email` при `PATCH /employees/{id}` (включая `409` при конфликте), работа CLI `create-admin`;
  - **RBAC и ownership по существующим роутерам:** `401` на защищённых ручках без токена, `403` для `employee` на админские и менеджерские эндпоинты (`employees`, `control-groups`, `roles`, `calendar*`, `approve`/`reject`, `collisions`, `reports`, `vacation-balances` и мутации балансов), `403` при попытке `employee` создать/изменить/отменить чужую заявку, прочитать чужие баланс/compliance/уведомления или подменить `actor_employee_id`/`reviewer_id`, фильтрация `GET /vacation-requests` и `GET /notifications` для `employee`, автоподстановка `reviewer_id` у `manager` и блокировка самосогласования (`422`).
