# Спецификация модуля «Справочник сотрудников, контрольные группы и ролевая матрица»

Документ фиксирует архитектуру, схему БД PostgreSQL, правила валидации и жизненного цикла, а также REST API контракт (OpenAPI) для ведения оргструктуры планирования отпусков.

Связанные документы:
- [GLOSSARY.md](../../GLOSSARY.md) — словарь доменных терминов;
- [0002-employee-role-matrix-model.md](../adr/0002-employee-role-matrix-model.md) — ADR по контекстной ролевой матрице и моделям удаления.

---

## 1. Границы задачи

### В рамках модуля
- Справочник функциональных **Ролей** команды (`/api/v1/roles`) с HEX-цветом для будущей диаграммы Ганта.
- Справочник **Сотрудников** (`/api/v1/employees`) с раздельным ФИО, уникальным `email` и мягкой архивацией (`is_active`).
- Справочник **Контрольных групп** (`/api/v1/control-groups`) с мягкой архивацией (`is_active`).
- **Ролевая матрица** (`/api/v1/control-groups/{group_id}/members/...`) — управление набором ролей сотрудника в конкретной контрольной группе и чтение состава/ролевой сводки группы.

### Вне рамок модуля
- Авторизация и матрица прав доступа (RBAC).
- Правила квотирования, проверки взаимозаменяемости и поиск коллизий отпусков.
- Лимиты/балансы дней отпуска, кадровые даты (дата найма/увольнения) и заявки на отпуск.
- Правило выбора единственного цвета полосы на диаграмме Ганта при нескольких ролях у сотрудника в одной группе (`is_primary` и т.п.).
- Клиентский интерфейс в `web/`.

### Новая зависимость (`backend/pyproject.toml`)
- `email-validator` (или `pydantic[email]`) — требуется для валидации `EmailStr` в схемах сотрудников.

---

## 2. Схема базы данных (PostgreSQL + SQLAlchemy 2.0)

Все временные метки хранятся как `TIMESTAMPTZ` в UTC. Строковые поля перед сохранением проходят нормализацию `.strip()`.

### 2.1. Таблица `roles` (справочник функциональных ролей)

| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `id` | `INTEGER` | `PRIMARY KEY GENERATED ALWAYS AS IDENTITY` | Суррогатный первичный ключ |
| `name` | `VARCHAR(100)` | `NOT NULL`, `CHECK (btrim(name) <> '')` | Название роли (например, «Аналитик», «Разработчик») |
| `description` | `VARCHAR(255)` | `NULL`, `CHECK (description IS NULL OR btrim(description) <> '')` | Опциональное описание роли |
| `color` | `VARCHAR(7)` | `NOT NULL`, `CHECK (color ~ '^#[0-9A-F]{6}$')` | HEX-цвет для визуализации в верхнем регистре (например, `#3B82F6`) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время создания записи |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время последнего обновления записи |

**Индексы:**
- `uq_roles_lower_name`: `UNIQUE INDEX ON roles (LOWER(name))` — регистронезависимая уникальность названий ролей.

### 2.2. Таблица `employees` (справочник сотрудников)

| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `id` | `INTEGER` | `PRIMARY KEY GENERATED ALWAYS AS IDENTITY` | Суррогатный первичный ключ |
| `last_name` | `VARCHAR(100)` | `NOT NULL`, `CHECK (btrim(last_name) <> '')` | Фамилия |
| `first_name` | `VARCHAR(100)` | `NOT NULL`, `CHECK (btrim(first_name) <> '')` | Имя |
| `middle_name` | `VARCHAR(100)` | `NULL`, `CHECK (middle_name IS NULL OR btrim(middle_name) <> '')` | Отчество (опционально) |
| `email` | `VARCHAR(255)` | `NOT NULL`, `CHECK (btrim(email) <> '')` | Корпоративный email (нормализуется в нижний регистр) |
| `is_active` | `BOOLEAN` | `NOT NULL`, `DEFAULT true` | Признак активного сотрудника (`false` — в архиве) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время создания записи |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время последнего обновления записи |

**Индексы:**
- `uq_employees_lower_email`: `UNIQUE INDEX ON employees (LOWER(email))` — глобальная регистронезависимая уникальность `email` по всей таблице (включая архивных сотрудников).
- `ix_employees_is_active_name`: `INDEX ON employees (is_active, last_name, first_name, id)` — ускорение фильтрации активных и сортировки списков.

### 2.3. Таблица `control_groups` (справочник контрольных групп)

| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `id` | `INTEGER` | `PRIMARY KEY GENERATED ALWAYS AS IDENTITY` | Суррогатный первичный ключ |
| `name` | `VARCHAR(150)` | `NOT NULL`, `CHECK (btrim(name) <> '')` | Название контрольной группы |
| `description` | `VARCHAR(255)` | `NULL`, `CHECK (description IS NULL OR btrim(description) <> '')` | Опциональное описание контура планирования |
| `is_active` | `BOOLEAN` | `NOT NULL`, `DEFAULT true` | Признак активной группы (`false` — в архиве) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время создания записи |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время последнего обновления записи |

**Индексы:**
- `uq_control_groups_lower_name`: `UNIQUE INDEX ON control_groups (LOWER(name))` — глобальная регистронезависимая уникальность названия по всей таблице (включая архивные группы).
- `ix_control_groups_is_active_name`: `INDEX ON control_groups (is_active, name, id)`.

### 2.4. Таблица `group_role_assignments` (ролевая матрица)

Единая таблица, одновременно определяющая состав **Контрольных групп** (`M:N`) и закрываемые **Сотрудниками** **Роли** внутри каждой группы.

| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `control_group_id` | `INTEGER` | `NOT NULL`, `REFERENCES control_groups(id) ON DELETE RESTRICT` | Ссылка на контрольную группу |
| `employee_id` | `INTEGER` | `NOT NULL`, `REFERENCES employees(id) ON DELETE RESTRICT` | Ссылка на сотрудника |
| `role_id` | `INTEGER` | `NOT NULL`, `REFERENCES roles(id) ON DELETE RESTRICT` | Ссылка на функциональную роль |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Момент назначения роли |

**Первичный ключ и индексы:**
- `PRIMARY KEY (control_group_id, employee_id, role_id)` — запрещает дублирование одной и той же роли у сотрудника в одной группе и автоматически покрывает выборки по `control_group_id` и `(control_group_id, employee_id)`.
- `ix_group_role_assignments_employee_id`: `INDEX ON group_role_assignments (employee_id, control_group_id)` — ускорение выборки групп для карточки сотрудника.
- `ix_group_role_assignments_role_id`: `INDEX ON group_role_assignments (role_id)` — ускорение фильтрации сотрудников по роли и проверки перед удалением роли.

---

## 3. Бизнес-правила, валидация и жизненный цикл

### 3.1. Нормализация и валидация полей (`422 Unprocessable Entity`)
- Обязательные текстовые поля (`roles.name`, `employees.last_name`, `employees.first_name`, `control_groups.name`) обрезаются `.strip()`, после обрезки не должны быть пустыми.
- Опциональные текстовые поля (`roles.description`, `employees.middle_name`, `control_groups.description`) обрезаются `.strip()`; если после обрезки получилась пустая строка `""`, значение нормализуется в `None` (`NULL`).
- `employees.email`: валидируется как корректный email-адрес (`EmailStr`), нормализуется `.strip().lower()`, максимальная длина 255 символов.
- `roles.color`: должен соответствовать формату `^#[0-9A-Fa-f]{6}$`; при сохранении приводится к верхнему регистру (`#RRGGBB`).
- В `PATCH`-запросах поддерживается частичное обновление: неуказанные поля не изменяются; передача явного `null` для необязательных полей (`description`, `middle_name`) очищает значение в БД, а передача `null` для обязательных полей отклоняется с `422`.

### 3.2. Уникальность и конфликты (`409 Conflict`)
- Попытка создать или переименовать роль в существующее `LOWER(name)` → `409 Conflict`.
- Попытка создать сотрудника или обновить `email` на уже занятый `LOWER(email)` (включая архивных сотрудников) → `409 Conflict`.
- Попытка создать или переименовать контрольную группу в существующее `LOWER(name)` (включая архивные группы) → `409 Conflict`.

### 3.3. Удаление и архивация
- **Роли (`DELETE /api/v1/roles/{role_id}`):** физическое удаление (`hard delete`). Если на роль ссылается хотя бы одна запись в `group_role_assignments` → `409 Conflict`.
- **Сотрудники (`DELETE /api/v1/employees/{employee_id}`):** мягкая архивация (`is_active = false`). Существующие строки `group_role_assignments` **сохраняются** для истории графиков. Если сотрудник существует и уже архивирован, повторный `DELETE` идемпотентно возвращает `204 No Content`. Реактивация выполняется через `PATCH /api/v1/employees/{employee_id}` (`{"is_active": true}`).
- **Контрольные группы (`DELETE /api/v1/control-groups/{group_id}`):** мягкая архивация (`is_active = false`). Исторические строки `group_role_assignments` **сохраняются**. Повторный `DELETE` уже архивной группы возвращает `204 No Content`. Реактивация выполняется через `PATCH /api/v1/control-groups/{group_id}` (`{"is_active": true}`).

### 3.4. Правила ролевой матрицы (`PUT` и `DELETE` участников)
- **Назначение/замена ролей (`PUT /api/v1/control-groups/{group_id}/members/{employee_id}/roles`):**
  - `role_ids` должен содержать минимум 1 элемент (`min_length=1`) без дубликатов (`422` при пустом списке или повторяющихся ID).
  - Если `group_id`, `employee_id` или хотя бы один `role_id` не найдены в БД → `404 Not Found`.
  - Если у контрольной группы или у сотрудника `is_active == false` → `409 Conflict` (нельзя создавать или изменять назначения для архивного сотрудника или внутри архивной группы).
  - В рамках одной транзакции набор строк `group_role_assignments` для пары `(group_id, employee_id)` синхронизируется с `role_ids` (удаляются отсутствующие, добавляются новые; операция идемпотентна).
- **Исключение сотрудника из группы (`DELETE /api/v1/control-groups/{group_id}/members/{employee_id}`):**
  - Удаляет все строки `group_role_assignments` для пары `(group_id, employee_id)`.
  - Допустимо в том числе для архивного сотрудника или архивной группы (для ручной очистки).
  - Если `group_id` не найден, `employee_id` не найден или сотрудник не состоит в этой группе (0 строк) → `404 Not Found`.

### 3.5. Правила выборки и фильтрации
- Во всех списках и вложенных массивах используется детерминированная сортировка:
  - роли: по `LOWER(name) ASC, id ASC`;
  - сотрудники: по `last_name ASC, first_name ASC, COALESCE(middle_name, '') ASC, id ASC`;
  - контрольные группы: по `LOWER(name) ASC, id ASC`.
- Query-параметр `status` в `GET /api/v1/employees` и `GET /api/v1/control-groups` принимает значения `Literal["active", "archived", "all"]`, значение по умолчанию — `"active"`.
- Query-параметр `q` (после `.strip()`, если непустой):
  - для `GET /api/v1/employees` — регистронезависимый поиск подстроки (`ILIKE`) по `last_name`, `first_name`, `middle_name`, `email` и полному ФИО (`last_name || ' ' || first_name || ...`);
  - для `GET /api/v1/control-groups` — `ILIKE` по `name`.
- Query-параметры `control_group_id` и `role_id` в `GET /api/v1/employees`:
  - при передаче только `control_group_id` — сотрудники, входящие в указанную группу;
  - при передаче только `role_id` — сотрудники, имеющие указанную роль хотя бы в одной группе;
  - при передаче обоих — сотрудники, закрывающие указанную `role_id` **именно в указанной** `control_group_id` (проверяется одной парой в `group_role_assignments`).
- В детальных ответах `GET /api/v1/control-groups/{group_id}` и `GET /api/v1/employees/{employee_id}` по умолчанию (`include_archived=false`) отображаются только активные участники / только активные группы; при `include_archived=true` включаются и архивные связи.
- Поле `role_summary` в `GET /api/v1/control-groups/{group_id}` всегда отражает актуальную укомплектованность ролей: перечисляет роли, присутствующие в выборке участников группы, с полем `active_employees_count` (число **активных** сотрудников группы, закрывающих данную роль).
- Все чтения выполняются пакетно (через `selectinload` / `JOIN` / агрегирующие запросы) без N+1 запросов к БД.

---

## 4. REST API и OpenAPI-контракт

Базовый префикс: `/api/v1`. Теги OpenAPI: `roles`, `employees`, `control-groups`.

### 4.1. Сводная таблица эндпоинтов

| Метод и путь | Тег | Назначение | Параметры / Тело | Коды ответов |
| --- | --- | --- | --- | --- |
| `GET /api/v1/roles` | `roles` | Список всех ролей | — | `200` |
| `GET /api/v1/roles/{role_id}` | `roles` | Карточка роли | Path: `role_id: int` | `200`, `404`, `422` |
| `POST /api/v1/roles` | `roles` | Создать роль | Body: `RoleCreate` | `201`, `409`, `422` |
| `PATCH /api/v1/roles/{role_id}` | `roles` | Обновить роль | Path: `role_id: int`; Body: `RoleUpdate` | `200`, `404`, `409`, `422` |
| `DELETE /api/v1/roles/{role_id}` | `roles` | Удалить неиспользуемую роль | Path: `role_id: int` | `204`, `404`, `409`, `422` |
| `GET /api/v1/employees` | `employees` | Список сотрудников с фильтрами и пагинацией | Query: `status`, `q`, `control_group_id`, `role_id`, `limit`, `offset` | `200`, `422` |
| `GET /api/v1/employees/{employee_id}` | `employees` | Карточка сотрудника и его группы/роли | Path: `employee_id: int`; Query: `include_archived: bool = false` | `200`, `404`, `422` |
| `POST /api/v1/employees` | `employees` | Создать сотрудника | Body: `EmployeeCreate` | `201`, `409`, `422` |
| `PATCH /api/v1/employees/{employee_id}` | `employees` | Обновить или реактивировать сотрудника | Path: `employee_id: int`; Body: `EmployeeUpdate` | `200`, `404`, `409`, `422` |
| `DELETE /api/v1/employees/{employee_id}` | `employees` | Архивировать сотрудника (`is_active = false`) | Path: `employee_id: int` | `204`, `404`, `422` |
| `GET /api/v1/control-groups` | `control-groups` | Список контрольных групп с пагинацией | Query: `status`, `q`, `limit`, `offset` | `200`, `422` |
| `GET /api/v1/control-groups/{group_id}` | `control-groups` | Карточка группы, участники и ролевая сводка | Path: `group_id: int`; Query: `include_archived: bool = false` | `200`, `404`, `422` |
| `POST /api/v1/control-groups` | `control-groups` | Создать контрольную группу | Body: `ControlGroupCreate` | `201`, `409`, `422` |
| `PATCH /api/v1/control-groups/{group_id}` | `control-groups` | Обновить или реактивировать группу | Path: `group_id: int`; Body: `ControlGroupUpdate` | `200`, `404`, `409`, `422` |
| `DELETE /api/v1/control-groups/{group_id}` | `control-groups` | Архивировать контрольную группу (`is_active = false`) | Path: `group_id: int` | `204`, `404`, `422` |
| `PUT /api/v1/control-groups/{group_id}/members/{employee_id}/roles` | `control-groups` | Задать набор ролей сотрудника в группе | Path: `group_id: int`, `employee_id: int`; Body: `MemberRolesUpdate` | `200`, `404`, `409`, `422` |
| `DELETE /api/v1/control-groups/{group_id}/members/{employee_id}` | `control-groups` | Исключить сотрудника из группы | Path: `group_id: int`, `employee_id: int` | `204`, `404`, `422` |

### 4.2. Pydantic-схемы контракта

```text
EntityStatusFilter = Literal["active", "archived", "all"]

# --- Roles ---

RoleCreate:
  name: str (min_length=1, max_length=100, stripped)
  description: str | None = None (max_length=255, stripped -> None if empty)
  color: str (regex ^#[0-9A-Fa-f]{6}$, normalized uppercase)

RoleUpdate:
  name: str | None = None (min_length=1, max_length=100, stripped)
  description: str | None = None (max_length=255, stripped -> None if empty)
  color: str | None = None (regex ^#[0-9A-Fa-f]{6}$, normalized uppercase)

RoleResponse:
  id: int
  name: str
  description: str | None
  color: str
  created_at: datetime
  updated_at: datetime

RoleBriefResponse:
  id: int
  name: str
  color: str

# --- Employees ---

EmployeeCreate:
  last_name: str (min_length=1, max_length=100, stripped)
  first_name: str (min_length=1, max_length=100, stripped)
  middle_name: str | None = None (max_length=100, stripped -> None if empty)
  email: EmailStr (max_length=255, normalized lowercase)

EmployeeUpdate:
  last_name: str | None = None (min_length=1, max_length=100, stripped)
  first_name: str | None = None (min_length=1, max_length=100, stripped)
  middle_name: str | None = None (max_length=100, stripped -> None if empty)
  email: EmailStr | None = None (max_length=255, normalized lowercase)
  is_active: bool | None = None

EmployeeResponse:
  id: int
  last_name: str
  first_name: str
  middle_name: str | None
  full_name: str                  # Вычисляемое поле: "Фамилия Имя[ Отчество]"
  email: str
  is_active: bool
  created_at: datetime
  updated_at: datetime

EmployeeGroupAssignmentResponse:
  control_group_id: int
  control_group_name: str
  control_group_is_active: bool
  roles: list[RoleBriefResponse]

EmployeeDetailResponse(EmployeeResponse):
  control_groups: list[EmployeeGroupAssignmentResponse]

EmployeeListResponse:
  items: list[EmployeeResponse]
  total: int
  limit: int
  offset: int

# --- Control Groups & Role Matrix ---

ControlGroupCreate:
  name: str (min_length=1, max_length=150, stripped)
  description: str | None = None (max_length=255, stripped -> None if empty)

ControlGroupUpdate:
  name: str | None = None (min_length=1, max_length=150, stripped)
  description: str | None = None (max_length=255, stripped -> None if empty)
  is_active: bool | None = None

ControlGroupResponse:
  id: int
  name: str
  description: str | None
  is_active: bool
  created_at: datetime
  updated_at: datetime

ControlGroupListItemResponse(ControlGroupResponse):
  active_members_count: int       # Число уникальных активных сотрудников в группе

ControlGroupListResponse:
  items: list[ControlGroupListItemResponse]
  total: int
  limit: int
  offset: int

MemberRolesUpdate:
  role_ids: list[int] (min_length=1, unique positive ints)

ControlGroupMemberResponse:
  employee_id: int
  last_name: str
  first_name: str
  middle_name: str | None
  full_name: str
  email: str
  is_active: bool
  roles: list[RoleBriefResponse]

RoleCoverageSummaryResponse:
  role: RoleBriefResponse
  active_employees_count: int

ControlGroupDetailResponse(ControlGroupResponse):
  members: list[ControlGroupMemberResponse]
  role_summary: list[RoleCoverageSummaryResponse]
```

*(Примечание: для `PATCH`-схем проверка «передано ли поле явно со значением `null` или не передано вообще» выполняется через `model.model_fields_set` в Pydantic v2, чтобы `{"description": null}` сбрасывал поле, а `{}` его не трогал; передача `null` в обязательные не-nullable поля, такие как `name`, `color`, `last_name`, `first_name`, `email`, `is_active`, отклоняется с `422`.)*

---

## 5. Требования к тестированию

Тесты организуются в отдельных подпапках по правилам `AGENTS.md` (например, `backend/tests/roles/`, `backend/tests/employees/`, `backend/tests/control_groups/` с обязательным `__init__.py`) поверх существующей тестовой БД и `AsyncClient` без моков SQLAlchemy-сессий.

Обязательные сценарии покрытия:
- **Роли:** создание с нормализацией цвета `#aabbcc -> #AABBCC`, регистронезависимая уникальность `name` (`409`), `PATCH` частичный и со сбросом `description`, запрет `DELETE` при наличии назначения в группе (`409`) и успешное удаление неиспользуемой роли (`204`).
- **Сотрудники:** раздельное ФИО и вычисляемое `full_name`, нормализация `email` и глобальная уникальность включая архивных (`409`), мягкое удаление (`DELETE -> is_active = false`, идемпотентность `204`), реактивация через `PATCH`, фильтрация `status=active|archived|all`, поиск `q`, фильтры `control_group_id` и `role_id` (включая их комбинацию в одной группе), пагинация `limit`/`offset`.
- **Контрольные группы:** CRUD, регистронезависимая уникальность `name` включая архивные (`409`), подсчёт `active_members_count` в списке, мягкая архивация (`DELETE`) и реактивация через `PATCH`.
- **Ролевая матрица:**
  - назначение нескольких ролей одному сотруднику в одной группе (`PUT .../roles`) и разных ролей в разных группах;
  - идемпотентная замена набора ролей повторным `PUT` (добавление и снятие части ролей);
  - ошибки `422` на пустой `role_ids` и дубликаты `role_ids`;
  - ошибки `404` при несуществующей группе/сотруднике/роли и при удалении несостоящего участника;
  - ошибки `409` при попытке `PUT .../roles` для архивного сотрудника или архивной группы;
  - сохранение исторических привязок при архивации сотрудника/группы и поведение `?include_archived=false|true` в `GET /control-groups/{id}` и `GET /employees/{id}`;
  - точность `role_summary` (`active_employees_count` не учитывает архивных сотрудников);
  - исключение сотрудника из группы через `DELETE .../members/{employee_id}` (в том числе очистка архивного сотрудника).
