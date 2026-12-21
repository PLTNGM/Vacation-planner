# Спецификация модуля «Справочник должностей»

Документ фиксирует схему БД PostgreSQL, миграцию данных, бизнес-правила синхронизации с `employees.position`, REST API контракт `/api/v1/positions` и интеграцию существующих экранов `web/` для задачи #72.

Связанные документы:
- [GLOSSARY.md](../../GLOSSARY.md) — определение термина **Должность**;
- [0005-excel-1c-export-and-employee-hr-fields.md](../adr/0005-excel-1c-export-and-employee-hr-fields.md) — кадровые реквизиты сотрудников и выгрузка `.xlsx` для 1С;
- [0008-departments-dictionary-and-sync.md](../adr/0008-departments-dictionary-and-sync.md) — базовый гибридный паттерн справочника на примере `departments`;
- [0009-positions-dictionary-and-sync.md](../adr/0009-positions-dictionary-and-sync.md) — ADR о выделении таблицы `positions` и синхронизации с `employees.position`;
- [departments-dictionary.md](./departments-dictionary.md) — эталонная спецификация справочника подразделений;
- [employees-and-roles.md](./employees-and-roles.md) — базовая спецификация справочника сотрудников и ролей.

---

## 1. Границы задачи

### В рамках модуля
- Плоская таблица `positions` (без иерархии `parent_id` и `children_count`) и Alembic-миграция с засевом уникальных непустых `employees.position` и заполнением `employees.position_id`.
- REST API `/api/v1/positions` (CRUD, архивирование через `is_active`, счётчик `employees_count`).
- Расширение `employees` полем `position_id` и гибридная синхронизация с текстовым `employees.position` при создании/обновлении сотрудников и переименовании должностей.
- Явный засев должностей в `backend/src/seed.py` (`_seed_positions`), где `"Разработчик (архив)"` получает `is_active = False`, остальные — `is_active = True`.
- Подключение существующих компонентов `web/` к `/api/v1/positions`: `DictionariesPage` (`PositionFormCard`, `PositionsListCard`), а также источников данных должностей в `EmployeeCreatePage` (`EmployeeForm`) и `EmployeesPage` (`EmployeeEditModal`).
- Удаление лишнего вызова `useAllEmployeesQuery({ status: "all" })` из `EmployeeCreatePage.tsx` после перехода на `usePositionsQuery("active")`.

### Вне рамок модуля
- Изменение вёрстки, Tailwind-стилей и разметки существующих UI-компонентов (подключаем только API, логику и источники данных).
- Иерархия должностей (`parent_id`, `children_count`).
- Добавление query-параметра фильтрации `?position=...` в `GET /api/v1/employees` или `GET /api/v1/reports/vacation-schedule.xlsx` и индекса по `LOWER(employees.position)`.
- Изменение формата выгрузки `GET /api/v1/reports/vacation-schedule.xlsx` (обратная совместимость сохраняется полностью через `employees.position`).
- Изменение экранов `ReportsPage` и `AdminDashboardPage` (фильтра по должности там нет).

---

## 2. Схема базы данных (PostgreSQL + SQLAlchemy 2.0)

### 2.1. Новая таблица `positions`

| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `id` | `INTEGER` | `PRIMARY KEY GENERATED ALWAYS AS IDENTITY` | Суррогатный первичный ключ |
| `name` | `VARCHAR(150)` | `NOT NULL`, `CHECK (btrim(name) <> '')` | Название должности (глобально уникально без учёта регистра) |
| `is_active` | `BOOLEAN` | `NOT NULL`, `DEFAULT true` | Признак активности (`false` — в архиве) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время создания |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время последнего обновления |

**Индексы:**
- `uq_positions_lower_name`: `UNIQUE INDEX ON positions (LOWER(name))` — глобальная регистронезависимая уникальность названий (включая архивные записи).
- `ix_positions_is_active_name`: `INDEX ON positions (is_active, LOWER(name), id)`.

### 2.2. Изменения таблицы `employees`

- Добавляется колонка `position_id INTEGER NULL REFERENCES positions(id) ON DELETE RESTRICT`.
- Добавляется индекс `ix_employees_position_id` (`WHERE position_id IS NOT NULL`).
- Колонка `employees.position VARCHAR(150) NULL` **сохраняется** как синхронизируемая копия `positions.name` для обратной совместимости с выгрузкой Excel для 1С, печатными формами и поиском.

### 2.3. Alembic-миграция данных (`upgrade` / `downgrade`)

Ревизия строится от `down_revision = "c4e8a91b2f3d"`.

В `upgrade()`:
1. Создать таблицу `positions` и индексы (`uq_positions_lower_name`, `ix_positions_is_active_name`).
2. Засеять `positions` из уникальных непустых `btrim(employees.position)`, дедуплицируя по `LOWER(btrim(position))` (канонический регистр — первое непустое значение по `ORDER BY id ASC`, `is_active = true`).
3. Добавить `employees.position_id` (`FK -> positions.id ON DELETE RESTRICT`) и частичный индекс `ix_employees_position_id`.
4. Проставить `employees.position_id = p.id` и выровнять `employees.position = p.name` по совпадению `LOWER(btrim(employees.position)) = LOWER(p.name)`.

В `downgrade()`:
1. Удалить индекс `ix_employees_position_id` и колонку `employees.position_id` (колонка `employees.position` остаётся с актуальными названиями).
2. Удалить таблицу `positions`.

### 2.4. Демо-данные (`backend/src/seed.py`)

- Добавить `_seed_positions(session)` по аналогии с `_seed_departments`:
  - засевать уникальные названия должностей из `_EMPLOYEE_SPECS` (регистронезависимый поиск перед вставкой);
  - для должности `"Разработчик (архив)"` устанавливать `is_active = False` (пример архивной должности в dev-среде);
  - для остальных должностей устанавливать `is_active = True`.
- В `_seed_employees` передавать `position_id = pos.id` и `position = pos.name`.

---

## 3. Бизнес-правила и инварианты

### 3.1. Нормализация и уникальность
- `name` обрезается `.strip()`, пустая строка отклоняется (`422 Unprocessable Entity`), максимальная длина — `150` символов (совпадает с `employees.position`).
- Уникальность `LOWER(name)` проверяется глобально среди всех записей (активных и архивных); конфликт → `409 Conflict`.

### 3.2. Статус `is_active` и удаление
- Перевод в архив (`PATCH { "is_active": false }`) разрешён даже при наличии привязанных сотрудников.
- Физическое удаление (`DELETE /api/v1/positions/{id}`) разрешено только при `employees_count == 0`; иначе → `409 Conflict` с указанием количества привязанных сотрудников.
- `employees_count` считает **всех** сотрудников (включая архивных), привязанных по `position_id` — число в UI совпадает с условием блокировки удаления.

### 3.3. Синхронизация `employees.position_id` ↔ `employees.position`

Логика полностью повторяет `resolve_employee_department` из [departments-dictionary.md](./departments-dictionary.md):

При `POST /api/v1/employees` и `PATCH /api/v1/employees/{employee_id}`:
1. Строковый `position` обрезается `.strip()`; пустая строка нормализуется в `None` (`null`).
2. Если в запросе переданы **и** `position_id`, **и** `position` — приоритет у `position_id`:
   - при `position_id: null` сбрасываются оба поля (`position_id = None`, `position = None`);
   - при `position_id: <int>` ищется запись в `positions` (`404 Not Found`, если не существует), в сотрудника записываются `position_id = pos.id` и `position = pos.name`.
3. Если передан только `position_id`:
   - аналогично п. 2 (при `null` — сброс обоих полей, иначе поиск и синхронизация имени).
4. Если передан только `position`:
   - при `null` (или пустой строке) — сброс обоих полей;
   - при непустой строке — поиск в `positions` по `LOWER(name)`:
     - найдена (в том числе **архивная** `is_active = false`) → привязка к ней **без изменения** её `is_active`, `employees.position` синхронизируется с каноническим `pos.name`;
     - не найдена → автоматическое создание активной записи `positions(name=trimmed, is_active=true)` в той же транзакции (с обработкой гонки по `uq_positions_lower_name`: `savepoint`/повторный `SELECT`) и привязка сотрудника.
5. Если при `PATCH /api/v1/employees/{id}` ни одно из полей не передано (сотрудник редактируется по другим полям), текущие `position_id` и `position` не меняются, даже если должность архивная.

При `PATCH /api/v1/positions/{id}`:
- Если `name` изменился (включая смену регистра), в той же транзакции выполняется `UPDATE employees SET position = :new_name WHERE position_id = :id`.

---

## 4. REST API контракт (`/api/v1/positions`)

### 4.1. Права доступа (RBAC)
- `GET /api/v1/positions`, `GET /api/v1/positions/{position_id}` — любой аутентифицированный пользователь (`get_current_account`).
- `POST`, `PATCH`, `DELETE` — только системная роль `admin` (`require_role(SystemRole.ADMIN)`).

### 4.2. Схемы Pydantic
- `PositionResponse`:
  - `id: int`
  - `name: str`
  - `is_active: bool`
  - `employees_count: int`
  - `created_at: datetime`
  - `updated_at: datetime`
- `PositionCreate`:
  - `name: str` (`min_length=1`, `max_length=150`, strip)
  - `is_active: bool = True`
- `PositionUpdate`:
  - `name: str | None = None` (`min_length=1`, `max_length=150`, strip; явный `null` → `422`)
  - `is_active: bool | None = None` (явный `null` → `422`)

### 4.3. Эндпоинты
- `GET /api/v1/positions?status=all|active|archived` (по умолчанию `all`) → `200 OK`, `list[PositionResponse]`, сортировка `LOWER(name) ASC, id ASC`. Без пагинации (как `/api/v1/roles` и `/api/v1/departments`).
- `GET /api/v1/positions/{position_id}` → `200 OK`, `PositionResponse` (`404`, если не найдено).
- `POST /api/v1/positions` → `201 Created`, `PositionResponse` (`409` при дубле имени, `422` при невалидных данных).
- `PATCH /api/v1/positions/{position_id}` → `200 OK`, `PositionResponse` (`404` при отсутствии должности, `409` при дубле имени, `422` при `null` в обязательных полях или невалидных данных).
- `DELETE /api/v1/positions/{position_id}` → `204 No Content` (`404`, если не найдено; `409`, если есть привязанные сотрудники).

### 4.4. Изменения в `/api/v1/employees`
- `EmployeeResponse` (и `EmployeeDetailResponse`) получает дополнительное поле `position_id: int | None`.
- `EmployeeCreate` и `EmployeeUpdate` получают опциональное поле `position_id: int | None = None` (`>= 1`).
- Query-параметр `?position=...` не добавляется. Поиск `?q=...` продолжает учитывать `employees.position`.

---

## 5. Интеграция фронтенда (`web/`)

Разметка, Tailwind-стили и вёрстка компонентов **не меняются**. Меняются только слой API/хуков, источники данных, пропсы состояний загрузки/ошибок и обработчики действий:

1. **API и entity (`web/src/shared/api/` + `web/src/entities/position/`):**
   - Добавить `endpoints.positions` (`/api/v1/positions`, `/api/v1/positions/{id}`).
   - Добавить типы `PositionResponse`, `PositionCreate`, `PositionUpdate`, расширить `EmployeeResponse`/`EmployeeCreate`/`EmployeeUpdate` опциональным `position_id`.
   - По аналогии с `entities/department` создать `positionsApi.ts` и TanStack Query хуки (`usePositionsQuery`, `useCreatePositionMutation`, `useUpdatePositionMutation`, `useDeletePositionMutation`) с инвалидацией кэшей `positions` и `employees` при изменении/переименовании.
2. **`DictionariesPage.tsx` (вкладка «Должности»):**
   - Удалить `defaultPositions`, `PositionRecord` (из `dictionaries-data.ts` и экспортов `features/dictionaries`) и локальный `useState` для должностей.
   - Подключить `usePositionsQuery("all")`, состояния загрузки/ошибки (повтор запроса), создание, редактирование, переключение `is_active` и удаление.
   - В `PositionFormCard` и `PositionsListCard` перевести `id` со `string` на `number` и добавить пропсы загрузки/ошибок/`isSubmitting` по аналогии с `DepartmentFormCard` и `DepartmentsListCard` (без изменения вёрстки и стилей).
   - Логика кнопки «Удалить» (унифицирована с вкладкой «Подразделения»):
     - `employees_count > 0` и должность активна → `PATCH { is_active: false }` с `info`-toast;
     - `employees_count > 0` и должность уже в архиве → `info`-toast «Нельзя удалить должность» без повторного `PATCH`;
     - `employees_count === 0` → `ConfirmModal`, после подтверждения `DELETE /api/v1/positions/{id}`.
   - Ошибки `409` и `422` отображать через `applyFormApiError` / `pickFieldErrors`.
3. **Потребители списка должностей:**
   - `EmployeeCreatePage` → `EmployeeForm`: заменить сбор `positions` из `useAllEmployeesQuery({ status: "all" })` на `usePositionsQuery("active")`; лишний `useAllEmployeesQuery({ status: "all" })` удалить.
   - `EmployeesPage` → `EmployeeEditModal`: заменить сбор `uniquePositions` из `allEmployees` на `usePositionsQuery("active")`.
   - Формы `EmployeeForm` и `EmployeeEditModal` сохраняют текущий свободный ввод с `<datalist>` и отправляют строковый `position` (бэкенд разрешает и синхронизирует `position_id`).

---

## 6. План проверок и критерии приёмки

### Backend (`backend/tests/positions/`)
- Миграция: засев уникальных `employees.position` (регистронезависимая дедупликация, игнорирование `NULL`/пустых), заполнение `position_id`, обратимый `downgrade`.
- CRUD `/api/v1/positions`: сортировка, фильтр `status=all|active|archived`, `employees_count` (с учётом архивных сотрудников).
- Уникальность `LOWER(name)` (`409` при дубле с учётом архивных и регистра).
- Удаление и архивация: архивация с сотрудниками (`200`), `DELETE` свободной (`204`), `DELETE` с сотрудником (в т.ч. архивным) (`409`).
- Синхронизация `employees`: переименование должности обновляет `employees.position`; приоритет `position_id` над `position`; trim и пустая строка → `null`; авто-создание при новом строковом `position` (включая проверку конкурентного дубля); привязка к существующей архивной должности без смены `is_active`; сохранение архивной должности при редактировании других полей сотрудника; сброс обоих полей при `null`/пустой строке.
- RBAC: `GET` доступен `employee`/`manager`/`admin`; `POST`/`PATCH`/`DELETE` для `employee`/`manager` → `403`.
- Регрессия выгрузки `GET /api/v1/reports/vacation-schedule.xlsx` после переименования должности.

### Frontend (`web/`)
- `DictionariesPage.test.tsx`: загрузка должностей с API (ошибка/повтор/пустой список), фильтрация, создание (`POST`), редактирование и переименование (`PATCH`), ошибки `409`/`422`, архивирование при `employees_count > 0` (и `info`-toast для уже архивной без повторного `PATCH`), `ConfirmModal` и `DELETE` при `employees_count === 0`, режим read-only для `manager`.
- `EmployeeCreatePage.test.tsx` и тесты `EmployeesPage`: адаптированы к моку `GET /api/v1/positions?status=active` и проходят без ошибок (проверено отсутствие лишнего `GET /api/v1/employees?status=all` в `EmployeeCreatePage`).
