# Спецификация модуля «Справочник подразделений»

Документ фиксирует схему БД PostgreSQL, миграцию данных, бизнес-правила синхронизации с `employees.department`, REST API контракт `/api/v1/departments` и интеграцию существующих экранов `web/` для задачи #71.

Связанные документы:
- [GLOSSARY.md](../../GLOSSARY.md) — определение термина **Подразделение**;
- [0005-excel-1c-export-and-employee-hr-fields.md](../adr/0005-excel-1c-export-and-employee-hr-fields.md) — кадровые реквизиты сотрудников и выгрузка `.xlsx` для 1С;
- [0008-departments-dictionary-and-sync.md](../adr/0008-departments-dictionary-and-sync.md) — ADR о выделении таблицы `departments` и синхронизации с `employees.department`;
- [employees-and-roles.md](./employees-and-roles.md) — базовая спецификация справочника сотрудников и ролей.

---

## 1. Границы задачи

### В рамках модуля
- Таблица `departments` и Alembic-миграция с засевом уникальных непустых `employees.department` и заполнением `employees.department_id`.
- REST API `/api/v1/departments` (CRUD, архивирование через `is_active`, иерархия `parent_id`, счётчики `employees_count` и `children_count`).
- Расширение `employees` полем `department_id` и синхронизация с текстовым `employees.department` при создании/обновлении сотрудников и переименовании подразделений.
- Подключение существующих компонентов `web/` к `/api/v1/departments`: `DictionariesPage` (`DepartmentFormCard`, `DepartmentsListCard`), а также источников данных подразделений в `EmployeeForm`, `EmployeeEditModal`, `EmployeesPage`, `EmployeeCreatePage`, `ReportFiltersCard`, `MonitoringCard`.

### Вне рамок модуля
- Изменение вёрстки, стилей и разметки существующих UI-компонентов (подключаем только API, логику и источники данных).
- Справочник должностей (`positions` — отдельная задача #72).
- Изменение формата выгрузки `GET /api/v1/reports/vacation-schedule.xlsx` (обратная совместимость сохраняется полностью через `employees.department`).
- Изменение модели контрольных групп и ролевой матрицы.

---

## 2. Схема базы данных (PostgreSQL + SQLAlchemy 2.0)

### 2.1. Новая таблица `departments`

| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `id` | `INTEGER` | `PRIMARY KEY GENERATED ALWAYS AS IDENTITY` | Суррогатный первичный ключ |
| `name` | `VARCHAR(150)` | `NOT NULL`, `CHECK (btrim(name) <> '')` | Название подразделения (глобально уникально без учёта регистра) |
| `parent_id` | `INTEGER` | `NULL`, `REFERENCES departments(id) ON DELETE RESTRICT`, `CHECK (parent_id IS NULL OR parent_id <> id)` | Родительское подразделение (иерархия) |
| `is_active` | `BOOLEAN` | `NOT NULL`, `DEFAULT true` | Признак активности (`false` — в архиве) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время создания |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время последнего обновления |

**Индексы:**
- `uq_departments_lower_name`: `UNIQUE INDEX ON departments (LOWER(name))` — глобальная регистронезависимая уникальность названий (включая архивные записи).
- `ix_departments_parent_id`: `INDEX ON departments (parent_id) WHERE parent_id IS NOT NULL` — быстрый подсчёт и проверка дочерних подразделений.
- `ix_departments_is_active_name`: `INDEX ON departments (is_active, LOWER(name), id)`.

### 2.2. Изменения таблицы `employees`

- Добавляется колонка `department_id INTEGER NULL REFERENCES departments(id) ON DELETE RESTRICT`.
- Добавляется индекс `ix_employees_department_id` (`WHERE department_id IS NOT NULL`).
- Колонка `employees.department VARCHAR(150) NULL` и индекс `ix_employees_lower_department` **сохраняются** как синхронизируемая копия `departments.name` для обратной совместимости с фильтрами и выгрузкой Excel для 1С.

### 2.3. Alembic-миграция данных (`upgrade` / `downgrade`)

В `upgrade()`:
1. Создать таблицу `departments` и индексы.
2. Засеять `departments` из уникальных непустых `btrim(employees.department)`, дедуплицируя по `LOWER(btrim(department))` (канонический регистр — первое непустое значение по `ORDER BY id ASC`, `is_active = true`, `parent_id = NULL`).
3. Добавить `employees.department_id` и индекс `ix_employees_department_id`.
4. Проставить `employees.department_id = d.id` и выровнять `employees.department = d.name` по совпадению `LOWER(btrim(employees.department)) = LOWER(d.name)`.

В `downgrade()`:
1. Удалить индекс `ix_employees_department_id` и колонку `employees.department_id` (колонка `employees.department` остаётся с актуальными названиями).
2. Удалить таблицу `departments`.

---

## 3. Бизнес-правила и инварианты

### 3.1. Нормализация и уникальность
- `name` обрезается `.strip()`, пустая строка отклоняется (`422 Unprocessable Entity`), максимальная длина — `150` символов (совпадает с `employees.department`).
- Уникальность `LOWER(name)` проверяется глобально среди всех записей (активных и архивных); конфликт → `409 Conflict`.

### 3.2. Иерархия (`parent_id`)
- `parent_id = null` — подразделение верхнего уровня.
- Несуществующий `parent_id` → `404 Not Found`.
- `parent_id == id` или ссылка на любого своего потомка (цикл любой глубины) → `422 Unprocessable Entity`.
- Указание архивного подразделения (`is_active = false`) в качестве нового `parent_id` при `POST` или смене родителя в `PATCH` → `409 Conflict`. Если в `PATCH` передан прежний `parent_id` (не меняется) и родитель уже в архиве — запрос не отклоняется.

### 3.3. Статус `is_active` и удаление
- Перевод в архив (`PATCH { "is_active": false }`) разрешён даже при наличии сотрудников или дочерних подразделений.
- Физическое удаление (`DELETE /api/v1/departments/{id}`) разрешено только при `employees_count == 0`, `children_count == 0` и отсутствии ссылок из `accounts.scope_department_id` и `account_invites.scope_department_id`; иначе → `409 Conflict` с указанием причины (привязаны сотрудники / есть дочерние подразделения / выбрано областью ответственности учётных записей или приглашений).
- `employees_count` считает **всех** сотрудников (включая архивных), привязанных по `department_id` — число в UI совпадает с условием блокировки удаления.
- `children_count` считает **все** дочерние подразделения (включая архивные).

### 3.4. Синхронизация `employees.department_id` ↔ `employees.department`

При `POST /api/v1/employees` и `PATCH /api/v1/employees/{employee_id}`:
1. Строковый `department` обрезается `.strip()`; пустая строка нормализуется в `None` (`null`).
2. Если в запросе переданы **и** `department_id`, **и** `department` — приоритет у `department_id`:
   - при `department_id: null` сбрасываются оба поля (`department_id = None`, `department = None`);
   - при `department_id: <int>` ищется запись в `departments` (`404 Not Found`, если не существует), в сотрудника записываются `department_id = dept.id` и `department = dept.name`.
3. Если передан только `department_id`:
   - аналогично п. 2 (при `null` — сброс обоих полей, иначе поиск и синхронизация имени).
4. Если передан только `department`:
   - при `null` (или пустой строке) — сброс обоих полей;
   - при непустой строке — поиск в `departments` по `LOWER(name)`:
     - найдена (в том числе **архивная** `is_active = false`) → привязка к ней **без изменения** её `is_active`, `employees.department` синхронизируется с каноническим `dept.name`;
     - не найдена → автоматическое создание активной записи `departments(name=trimmed, is_active=true, parent_id=None)` в той же транзакции (с обработкой гонки по `uq_departments_lower_name`: `savepoint`/повторный `SELECT`) и привязка сотрудника.
5. Если при `PATCH /api/v1/employees/{id}` ни одно из полей не передано (сотрудник редактируется по другим полям), текущие `department_id` и `department` не меняются, даже если подразделение архивное.

При `PATCH /api/v1/departments/{id}`:
- Если `name` изменился (включая смену регистра), в той же транзакции выполняется `UPDATE employees SET department = :new_name WHERE department_id = :id`.

---

## 4. REST API контракт (`/api/v1/departments`)

### 4.1. Права доступа (RBAC)
- `GET /api/v1/departments`, `GET /api/v1/departments/{department_id}` — любой аутентифицированный пользователь (`get_current_account`).
- `POST`, `PATCH`, `DELETE` — только системная роль `admin` (`require_role(SystemRole.ADMIN)`).

### 4.2. Схемы Pydantic
- `DepartmentResponse`:
  - `id: int`
  - `name: str`
  - `parent_id: int | None`
  - `is_active: bool`
  - `employees_count: int`
  - `children_count: int`
  - `created_at: datetime`
  - `updated_at: datetime`
- `DepartmentCreate`:
  - `name: str` (`min_length=1`, `max_length=150`, strip)
  - `parent_id: int | None = None` (`>= 1`)
  - `is_active: bool = True`
- `DepartmentUpdate`:
  - `name: str | None = None` (`min_length=1`, `max_length=150`, strip; явный `null` → `422`)
  - `parent_id: int | None = None` (`>= 1`; явный `null` разрешён и снимает родителя)
  - `is_active: bool | None = None` (явный `null` → `422`)

### 4.3. Эндпоинты
- `GET /api/v1/departments?status=all|active|archived` (по умолчанию `all`) → `200 OK`, `list[DepartmentResponse]`, сортировка `LOWER(name) ASC, id ASC`. Без пагинации (как `/api/v1/roles`).
- `GET /api/v1/departments/{department_id}` → `200 OK`, `DepartmentResponse` (`404`, если не найдено).
- `POST /api/v1/departments` → `201 Created`, `DepartmentResponse` (`404` при несуществующем `parent_id`, `409` при дубле имени или архивном `parent_id`, `422` при невалидных данных).
- `PATCH /api/v1/departments/{department_id}` → `200 OK`, `DepartmentResponse` (`404` при отсутствии подразделения или нового `parent_id`, `409` при дубле имени или смене на архивного родителя, `422` при цикле / `null` в обязательных полях).
- `DELETE /api/v1/departments/{department_id}` → `204 No Content` (`404`, если не найдено; `409`, если есть привязанные сотрудники, дочерние подразделения или привязка из `accounts.scope_department_id` / `account_invites.scope_department_id`).

### 4.4. Изменения в `/api/v1/employees`
- `EmployeeResponse` (и `EmployeeDetailResponse`) получает дополнительное поле `department_id: int | None`.
- `EmployeeCreate` и `EmployeeUpdate` получают опциональное поле `department_id: int | None = None` (`>= 1`).
- Фильтрация `GET /api/v1/employees?department=...` и `GET /api/v1/reports/vacation-schedule.xlsx?department=...` продолжает работать по `LOWER(employees.department) = LOWER(:department)`.

---

## 5. Интеграция фронтенда (`web/`)

Разметка, стили и вёрстка компонентов **не меняются**. Меняются только слой API/хуков, источники данных и обработчики действий:

1. **API и entity (`web/src/shared/api/` + `web/src/entities/department/`):**
   - Добавить `endpoints.departments` (`/api/v1/departments`, `/api/v1/departments/{id}`).
   - Добавить типы `DepartmentResponse`, `DepartmentCreate`, `DepartmentUpdate`, расширить `EmployeeResponse`/`EmployeeCreate`/`EmployeeUpdate` опциональным `department_id`.
   - По аналогии с `entities/role` создать `departmentsApi.ts` и TanStack Query хуки (`useDepartmentsQuery`, `useCreateDepartmentMutation`, `useUpdateDepartmentMutation`, `useDeleteDepartmentMutation`) с инвалидацией кэшей `departments` и `employees` при изменении/переименовании.
2. **`DictionariesPage.tsx` (вкладка «Подразделения»):**
   - Удалить `defaultDepartmentRecords` и локальный `useState` для подразделений.
   - Подключить `useDepartmentsQuery("all")`, состояния загрузки/ошибки, создание, редактирование, переключение `is_active` и удаление.
   - Логика кнопки «Удалить» (сохраняя текущую подсказку в `DepartmentFormCard`):
     - `employees_count > 0` → `PATCH { is_active: false }` с информационным toast;
     - `employees_count === 0 && children_count > 0` → вызов `DELETE`, отображение `409` в toast;
     - `employees_count === 0 && children_count === 0` → существующий `ConfirmModal`, после подтверждения `DELETE /api/v1/departments/{id}`.
   - Ошибки `409` и `422` отображать через `applyFormApiError` / `pickFieldErrors`.
   - Вкладку «Должности» (`defaultPositions`) не трогать (issue #72).
3. **Потребители списка подразделений:**
   - `EmployeeCreatePage` → `EmployeeForm`: `useDepartmentsQuery("active")`.
   - `EmployeesPage` → `EmployeeEditModal`: `useDepartmentsQuery("active")`.
   - `ReportsPage` / `useReportData` → `ReportFiltersCard`: `useDepartmentsQuery("all")`.
   - `AdminDashboardPage` → `MonitoringCard`: `useDepartmentsQuery("all")`.

---

## 6. План проверок и критерии приёмки

### Backend (`backend/tests/departments/`)
- Миграция: засев уникальных `employees.department` (регистронезависимая дедупликация, игнорирование `NULL`/пустых), заполнение `department_id`, обратимый `downgrade`.
- CRUD `/api/v1/departments`: сортировка, фильтр `status=all|active|archived`, `employees_count` (с учётом архивных сотрудников) и `children_count`.
- Уникальность `LOWER(name)` (`409` при дубле с учётом архивных и регистра).
- Иерархия: `parent_id`, запрет self-parent и цикла глубиной >= 2 (`422`), несуществующий `parent_id` (`404`), архивный новый `parent_id` (`409`), сохранение прежнего архивного `parent_id` при правке других полей (`200`).
- Удаление и архивация: архивация с сотрудниками/детьми (`200`), `DELETE` свободного (`204`), `DELETE` с сотрудником (в т.ч. архивным) (`409`), `DELETE` с дочерним (`409`).
- Синхронизация `employees`: переименование подразделения обновляет `employees.department`; приоритет `department_id` над `department`; авто-создание при новом строковом `department` (включая проверку конкурентного дубля); привязка к существующему архивному подразделению без смены `is_active`; сохранение архивного подразделения при редактировании других полей сотрудника; сброс обоих полей при `null`/пустой строке.
- RBAC: `GET` доступен `employee`/`manager`/`admin`; `POST`/`PATCH`/`DELETE` для `employee`/`manager` → `403`.
- Регрессия выгрузки `GET /api/v1/reports/vacation-schedule.xlsx` после переименования подразделения.

### Frontend (`web/`)
- `DictionariesPage.test.tsx`: загрузка с API (ошибка/повтор/пустой список), фильтрация, создание (`POST`), редактирование и переименование (`PATCH`), ошибки `409`/`422`, архивирование при `employees_count > 0`, `ConfirmModal` и `DELETE` при `0/0`, `409` при `children_count > 0`, режим read-only для `manager`.
- Существующие тесты `EmployeeCreatePage`, `EmployeesPage`, `ReportsPage`, `AdminDashboardPage` адаптированы к моку `GET /api/v1/departments` и проходят без ошибок.
