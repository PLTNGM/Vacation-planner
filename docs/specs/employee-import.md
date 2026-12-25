# Спецификация модуля «Массовый импорт сотрудников из Excel/CSV»

Документ фиксирует схему БД PostgreSQL, правила разбора и валидации `.xlsx`/`.csv`, жизненный цикл сессии импорта, REST API контракт и требования к тестированию для issue `#109` (связанный клиентский issue — `#118`).

Связанные документы:
- [GLOSSARY.md](../../GLOSSARY.md) — словарь доменных терминов;
- [0014-stateful-employee-import-sessions.md](../adr/0014-stateful-employee-import-sessions.md) — ADR по stateful-таблице `employee_imports`, отказу от хранения сырых файлов и очистке `parsed_rows → protocol_rows`;
- [employees-and-roles.md](./employees-and-roles.md) — базовая модель и правила справочника сотрудников;
- [web-backend-requirements.md](./web-backend-requirements.md) — требования к подключению веб-интерфейса (раздел 4).

---

## 1. Границы задачи

### В рамках `#109`
- Серверный шаблон `.xlsx` с каноническими колонками (`GET /api/v1/employees/import/template`).
- Двухшаговый импорт **Сотрудников** из `.xlsx`/`.csv`: предпросмотр без записи в основные таблицы (`POST /api/v1/employees/import/preview`) и подтверждение с выбором режима `add | update | merge` (`POST /api/v1/employees/import/confirm`).
- Таблица `employee_imports` (история импортов, `preview` → `completed | failed`, ленивый TTL 24 ч).
- Просмотр списка импортов, карточки импорта и выгрузка полного CSV-протокола (`GET /api/v1/employees/import`, `GET /api/v1/employees/import/{import_id}`, `GET /api/v1/employees/import/{import_id}/protocol`).
- Автоматическое разрешение и создание отсутствующих **Подразделений** и **Должностей** на этапе `confirm`.
- Синхронизация `Account.email` при смене `email` сотрудника со связанной **Учётной записью**.
- Отправка **Событийных уведомлений** `import_completed` и `import_failed` администратору.
- Автотесты в `backend/tests/employee_import/`.

### Вне рамок `#109`
- Изменение схемы таблицы `employees` (колонки `Руководитель`, `Дата приёма`, `Дополнительный отпуск, дней`, `За НРД, дней`, `Остаток прошлых лет` и `Статус` / `is_active` **не входят**).
- Создание **Операций баланса** при импорте.
- Создание **Учётных записей**, приглашений (`account_invites`) и изменение `is_active` сотрудников.
- Назначение в **Контрольные группы** и **Роли** (`group_role_assignments`).
- Фоновая очистка протухших `preview` и эндпоинт `DELETE` для удаления сессий импорта.
- Изменения фронтенда в `web/` (вынесено в `#118`).

### Зависимости
Новые пакеты в `backend/pyproject.toml` не требуются: `openpyxl`, `email-validator` и `python-multipart` уже подключены.

---

## 2. Формат входного файла и серверный шаблон

### 2.1. Колонки шаблона

Канонический порядок колонок в шаблоне `.xlsx`:

| № | Заголовок в шаблоне | Поле модели | Обязательность | Формат / ограничения | Пустая ячейка при создании | Пустая ячейка при `update`/`merge` | Алиасы |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `Табельный номер` | `tab_number` | нет | строка ≤ 50 символов; уникальна по `LOWER(tab_number)` | `NULL` | не изменять | — |
| 2 | `Фамилия` | `last_name` | **да** | строка 1..100 символов | ошибка строки | ошибка строки | — |
| 3 | `Имя` | `first_name` | **да** | строка 1..100 символов | ошибка строки | ошибка строки | — |
| 4 | `Отчество` | `middle_name` | нет | строка ≤ 100 символов | `NULL` | не изменять | — |
| 5 | `Рабочий e-mail` | `email` | **да** | валидный email (`EmailStr`), ≤ 255 символов, `LOWER` | ошибка строки | ошибка строки | `E-mail`, `Email` |
| 6 | `Подразделение` | `department` | нет | строка ≤ 150 символов | `NULL` | не изменять | — |
| 7 | `Должность` | `position` | нет | строка ≤ 150 символов | `NULL` | не изменять | — |
| 8 | `Годовая норма отпуска, дней` | `annual_vacation_days` | нет | строго целое число `0..366` | `28` | не изменять | — |

Алиас `Основной отпуск, дней` намеренно не поддерживается, чтобы не смешивать единую **Годовую норму отпуска** с разбивкой «основной / дополнительный / НРД».

### 2.2. Разбор заголовков

- Заголовком считается первая строка файла (индекс строки `1`).
- Имя заголовка нормализуется: удаление `\uFEFF`, замена неразрывных пробелов `\u00A0` на обычный пробел, `.strip()`, схлопывание повторяющихся пробелов, `.lower()`.
- Порядок колонок во входном файле произвольный.
- Если отсутствуют обязательные колонки (`Фамилия`, `Имя`, `Рабочий e-mail`) → `422`.
- Если несколько заголовков файла маппятся в одно и то же поле (например, одновременно присутствуют `Рабочий e-mail` и `E-mail` либо две колонки `Фамилия`) → `422` (перезапись запрещена).
- Неизвестные дополнительные колонки (например, служебные поля выгрузки 1С) игнорируются; их исходные имена возвращаются в `ignored_columns[]`.

### 2.3. Лимиты и правила чтения `.xlsx` / `.csv`

- **Расширения:** допускаются только `.xlsx` и `.csv` (без учёта регистра); иначе `422`.
- **Размер файла:** максимум **5 МБ** (`5_242_880` байт); при превышении возвращается `413 Content Too Large` (чтение не более `5_242_880 + 1` байт, аналогично импорту календаря).
- **Пустые файлы / отсутствие строк данных:** `422`.
- **Лимит строк:** максимум **10 000** непустых строк данных; при превышении `422`.
- **Пустые строки:** полностью пустые строки (все значимые ячейки пусты после `.strip()`) пропускаются без ошибки.
- **Нумерация строк `row`:** везде используется реальный `1`-based номер строки файла (шапка = `1`, первая строка данных = `2`).
- **`.xlsx`:**
  - Перед открытием `openpyxl` проверяется ZIP-архив (защита от zip-bomb: суммарный распакованный размер записей `<= 50 МБ` (`52_428_800` байт), число записей в архиве `<= 1000`, коэффициент сжатия `<= 100`; повреждённый/не-ZIP файл → `422`).
  - Чтение выполняется через `openpyxl.load_workbook(..., read_only=True, data_only=True)`, только **первый лист**.
  - `tab_number` при числовом значении ячейки (`int` или целый `float`, например `4213.0`) преобразуется в строку без суффикса `.0` (`"4213"`); `bool` отклоняется как ошибка строки; дробный `float` (например `4213.5`) отклоняется как ошибка строки.
  - Для `annual_vacation_days`: принимаются `int`, целый `float` (например `28.0`) или строковое представление целого числа (без знаков дробной части); `bool`, дробные числа и нечисловые строки — ошибка строки.
  - Формулы без кэшированного значения (возвращают `None` при `data_only=True`) считаются пустой ячейкой; строковые ошибки Excel (`#REF!`, `#N/A`, `#DIV/0!` и т. п.) — ошибка строки.
  - Строковые значения очищаются `.strip()`; неразрывные пробелы `\u00A0` заменяются на обычный пробел перед `.strip()`.
- **`.csv`:**
  - Декодирование: сначала `utf-8-sig` (покрывает `UTF-8` и `UTF-8 BOM`), при `UnicodeDecodeError` — fallback `cp1251`; при невозможности декодировать → `422`.
  - Автоопределение разделителя по первой непустой строке: `;` или `,` (предпочтение разделителю с большим числом вхождений вне кавычек).

### 2.4. Серверный шаблон `GET /api/v1/employees/import/template`

- Генерируется через `openpyxl` (один лист, например «Сотрудники»).
- Первая строка — 8 канонических заголовков из п. 2.1.
- Для колонки `Табельный номер` выставляется текстовый формат ячейки `@` (для заголовка и запаса пустых строк / `column_dimensions`), чтобы Excel не обрезал ведущие нули и не конвертировал значения в числа.
- `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`.
- `Content-Disposition: attachment; filename="employees-import-template.xlsx"`.

---

## 3. Схема базы данных (`employee_imports`)

Все временные метки хранятся как `TIMESTAMPTZ` в UTC. Сырой бинарник загруженного файла в БД **не хранится**.

| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `id` | `INTEGER` | `PRIMARY KEY GENERATED ALWAYS AS IDENTITY` | Идентификатор сессии импорта |
| `status` | `VARCHAR(20)` | `NOT NULL`, `IN ('preview', 'completed', 'failed')` | Состояние сессии |
| `mode` | `VARCHAR(20)` | `NULL`, `IN ('add', 'update', 'merge')` | Режим, выбранный на `confirm` |
| `file_name` | `VARCHAR(255)` | `NOT NULL`, `CHECK (btrim(file_name) <> '')` | Имя исходного файла (при необходимости обрезается до 255 символов) |
| `file_size` | `INTEGER` | `NOT NULL`, `CHECK (file_size >= 0)` | Размер исходного файла в байтах |
| `total_rows` | `INTEGER` | `NOT NULL`, `DEFAULT 0`, `CHECK (total_rows >= 0)` | Всего непустых строк данных в файле |
| `created_count` | `INTEGER` | `NOT NULL`, `DEFAULT 0`, `CHECK (created_count >= 0)` | Фактически создано сотрудников |
| `updated_count` | `INTEGER` | `NOT NULL`, `DEFAULT 0`, `CHECK (updated_count >= 0)` | Фактически обновлено сотрудников |
| `unchanged_count` | `INTEGER` | `NOT NULL`, `DEFAULT 0`, `CHECK (unchanged_count >= 0)` | Совпавшие строки без изменений полей |
| `skipped_count` | `INTEGER` | `NOT NULL`, `DEFAULT 0`, `CHECK (skipped_count >= 0)` | Пропущено из-за выбранного `mode` |
| `error_count` | `INTEGER` | `NOT NULL`, `DEFAULT 0`, `CHECK (error_count >= 0)` | Строки с ошибками (на `preview` — ошибки файла/проверки; после `confirm` — итоговое число ошибок) |
| `ignored_columns` | `JSONB` | `NOT NULL`, `DEFAULT '[]'::jsonb` | Проигнорированные лишние колонки |
| `created_departments` | `JSONB` | `NOT NULL`, `DEFAULT '[]'::jsonb` | Названия подразделений, фактически созданных на `confirm` |
| `created_positions` | `JSONB` | `NOT NULL`, `DEFAULT '[]'::jsonb` | Названия должностей, фактически созданных на `confirm` |
| `parsed_rows` | `JSONB` | `NULL` | Распарсенные строки (только в `preview`; очищается в `NULL` при переходе в `completed`/`failed`) |
| `protocol_rows` | `JSONB` | `NULL` | Полный итоговый протокол строк (заполняется только в `completed`/`failed`) |
| `error_message` | `VARCHAR(500)` | `NULL`, `CHECK (error_message IS NULL OR btrim(error_message) <> '')` | Причина системного сбоя или отсутствия строк к применению |
| `created_by_account_id` | `INTEGER` | `NULL`, `REFERENCES accounts(id) ON DELETE SET NULL` | Администратор, выполнивший `preview` |
| `created_by_name` | `VARCHAR(255)` | `NOT NULL`, `CHECK (btrim(created_by_name) <> '')` | Снимок отображаемого имени автора `preview` |
| `confirmed_by_account_id` | `INTEGER` | `NULL`, `REFERENCES accounts(id) ON DELETE SET NULL` | Администратор, выполнивший `confirm` |
| `confirmed_by_name` | `VARCHAR(255)` | `NULL`, `CHECK (confirmed_by_name IS NULL OR btrim(confirmed_by_name) <> '')` | Снимок отображаемого имени подтвердившего администратора |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время создания `preview` |
| `expires_at` | `TIMESTAMPTZ` | `NOT NULL` | Момент истечения TTL (`created_at + interval '24 hours'`) |
| `confirmed_at` | `TIMESTAMPTZ` | `NULL` | Время перехода в `completed` или `failed` |

**Согласованность состояний (`CHECK`):**
- `(status = 'preview' AND mode IS NULL AND confirmed_at IS NULL AND parsed_rows IS NOT NULL AND protocol_rows IS NULL)`
- `OR (status IN ('completed', 'failed') AND mode IS NOT NULL AND confirmed_at IS NOT NULL AND parsed_rows IS NULL AND protocol_rows IS NOT NULL)`

*(При системном сбое БД до формирования итогового протокола в `protocol_rows` записывается пустой массив `[]`, а текст причины — в `error_message`.)*

**Индексы:**
- `ix_employee_imports_created_at_id`: `INDEX ON employee_imports (created_at DESC, id DESC)`;
- `ix_employee_imports_status_created_at`: `INDEX ON employee_imports (status, created_at DESC)`;
- `ix_employee_imports_created_by_account_id`: `INDEX ON employee_imports (created_by_account_id) WHERE created_by_account_id IS NOT NULL`;
- `ix_employee_imports_confirmed_by_account_id`: `INDEX ON employee_imports (confirmed_by_account_id) WHERE confirmed_by_account_id IS NOT NULL`.

**Инфраструктурные точки синхронизации:**
- Экспортировать `EmployeeImport`, `EmployeeImportStatus`, `EmployeeImportMode` из `backend/src/models/__init__.py`.
- Добавить `employee_imports` в `TRUNCATE_TABLES_SQL` (`backend/tests/conftest.py`) и `TRUNCATE_ALL_SQL` (`backend/src/seed.py`).

### 3.1. Структура элементов `parsed_rows` и `protocol_rows`

Элемент `parsed_rows` (сохраняется на `preview`):
- `row: int` — реальный `1`-based номер строки файла;
- `tab_number: str | None`;
- `last_name: str | None`;
- `first_name: str | None`;
- `middle_name: str | None`;
- `email: str | None` (в `LOWER`, если распознан);
- `department: str | None`;
- `position: str | None`;
- `annual_vacation_days: int | None`;
- `parse_errors: list[str]` — ошибки синтаксиса/обязательности/длины/диапазона, выявленные при разборе файла (включая дубли внутри файла).

Элемент `protocol_rows` (сохраняется на `confirm`):
- `row: int`;
- `status: "created" | "updated" | "unchanged" | "skipped" | "error"`;
- `tab_number: str | None`;
- `last_name: str | None`;
- `first_name: str | None`;
- `middle_name: str | None`;
- `email: str | None`;
- `message: str` — описание результата (текст ошибки, причина пропуска по режиму, пометка «архивный сотрудник», список обновлённых полей или «Без изменений»).

---

## 4. Бизнес-правила, сопоставление и жизненный цикл

### 4.1. Проверка дублей внутри файла

- Проверяется по **всем** непустым строкам файла, у которых заполнен `tab_number` (в `LOWER`) или корректно заполнен/распарсен `email` (в `LOWER`), даже если в той же строке есть ошибка в другом поле.
- Если одно значение `tab_number` или `email` встречается более чем в одной строке, **все** участвующие строки получают ошибку (дубликат не «разрешается» в пользу первой строки).

### 4.2. Сопоставление с БД

Приоритет поиска существующего **Сотрудника** (по всей таблице `employees`, включая архивных `is_active = false`):
1. По `LOWER(tab_number)` (если `tab_number` задан в строке).
2. По `LOWER(email)` (если `email` валиден).

Конфликты и особые случаи:
- Если `tab_number` совпал с сотрудником A, а `email` — с сотрудником B (`A.id != B.id`) → ошибка строки.
- Если найден ровно один сотрудник и новый `email` отличается от текущего:
  - проверяем, не занят ли новый `LOWER(email)` другим `Employee` или другой `Account` (кроме `Account`, привязанной к этому же `employee.id`); при конфликте → ошибка строки;
  - на `confirm` обновляем `Employee.email` и синхронизируем связанную `Account.email` через `sync_linked_account_email`.
- **Архивные сотрудники (`is_active = false`):**
  - статус `is_active` никогда не изменяется;
  - в режиме `add` строка пропускается (`skipped`, сообщение с пометкой архивного сотрудника);
  - в режимах `update`/`merge` поля обновляются (или фиксируется `unchanged`) с сохранением `is_active = false` и пометкой в сообщении.

### 4.3. Справочники `Подразделение` и `Должность`

- Сопоставление выполняется по `LOWER(name)` по всей таблице `departments` / `positions` (включая архивные записи, без авто-разархивации).
- При совпадении сохраняется канонический регистр названия существующего справочника (если в файле `"отдел разработки"`, а в справочнике `"Отдел разработки"`, сотруднику присваивается `"Отдел разработки"`, и это само по себе не считается изменением).
- На `preview` в `departments`/`positions` ничего **не создаётся**; уникальные отсутствующие названия возвращаются в `new_departments[]` и `new_positions[]` (учитываются по строкам без ошибок файла для режимов, способных создавать/обновлять, либо по всем строкам без ошибок — на уровне уникальных нормализованных имён с сохранением исходного регистра первого вхождения).
- На `confirm` отсутствующие записи создаются через `get_or_create_department_by_name` / `get_or_create_position_by_name` только для строк, которые фактически применяются (`created` или `updated`), а не для ошибочных или пропущенных по `mode`. Фактически созданные названия попадают в `created_departments[]` и `created_positions[]`.

### 4.4. Пустые ячейки и определение `unchanged`

- Для **нового** сотрудника (`created`):
  - пустые `tab_number`, `middle_name`, `department`, `position` → `NULL`;
  - пустой `annual_vacation_days` → `28`.
- Для **существующего** сотрудника (`update` / `merge`):
  - пустые `tab_number`, `middle_name`, `department`, `position`, `annual_vacation_days` сохраняют текущее значение в БД;
  - эффективные значения сравниваются с текущими `(last_name, first_name, middle_name, email, tab_number, department_id, position_id, annual_vacation_days)`;
  - если все поля совпадают → статус `unchanged`, `UPDATE` не выполняется, `updated_at` не меняется.

### 4.5. Матрица режимов `add | update | merge`

| Классификация строки | `add` | `update` | `merge` |
| --- | --- | --- | --- |
| Ошибка файла или БД-конфликт | `error` | `error` | `error` |
| Новый сотрудник | `created` | `skipped` | `created` |
| Существующий (есть отличия) | `skipped` | `updated` | `updated` |
| Существующий (отличий нет) | `skipped` | `unchanged` | `unchanged` |

### 4.6. Атомарность, перепроверка на `confirm` и статусы исхода

- На `confirm` строка `employee_imports` блокируется через `SELECT ... FOR UPDATE`:
  - запись не найдена → `404`;
  - `status != 'preview'` → `409 Conflict`;
  - `now() > expires_at` → `409 Conflict` (ленивая проверка TTL 24 ч, запись остаётся в `preview` или помечается протухшей при необходимости — в `#109` статус не меняем, возвращаем `409`).
- Внутри той же транзакции все строки из `parsed_rows` **повторно** проверяются по актуальному состоянию `employees`, `accounts`, `departments` и `positions`:
  - конфликтующие строки (например, из-за дрейфа БД между `preview` и `confirm`) переводятся в `error` в `protocol_rows`;
  - остальные валидные строки применяются атомарно (с блокировкой обновляемых записей `employees` в детерминированном порядке `id ASC`, чтобы исключить deadlock при параллельных изменениях);
  - при построчной записи в `confirm` каждая строка оборачивается в `SAVEPOINT` (`async with db.begin_nested()`) либо проверяется с учётом конечного состояния батча (чтобы обмен `email`/`tab_number` внутри одного пакета или `IntegrityError` по одной строке не роняли всю транзакцию — конфликтующая строка откатывается до `SAVEPOINT` и фиксируется как `error` в `protocol_rows`).
- **Исход `completed` vs `failed`:**
  - если `created_count + updated_count + unchanged_count > 0` (в том числе `created = 0, updated = 0, unchanged > 0`):
    - переводим `employee_imports` в `completed`, очищаем `parsed_rows = NULL`, записываем `protocol_rows`, создаём уведомление `import_completed`, делаем `commit`, возвращаем `200 OK`;
  - если `created_count + updated_count + unchanged_count == 0` (не применена и не подтверждена ни одна строка):
    - переводим `employee_imports` в `failed`, очищаем `parsed_rows = NULL`, записываем `protocol_rows` и `error_message`, создаём уведомление `import_failed`, выполняем **`commit` до выброса исключения**, затем выбрасываем `HTTPException(409)` с `detail` и `import_id`;
  - при неожиданном исключении БД/обработки во время записи:
    - выполняем `await db.rollback()` основной транзакции;
    - открываем **отдельную сессию** через `async_session_factory` (с возможностью переопределения в тестах), под `FOR UPDATE` переводим `employee_imports` в `failed` (если ещё в `preview`), выставляем `parsed_rows = NULL`, `protocol_rows = []`, `error_message` (обрезано до 500 символов), `confirmed_at`, `confirmed_by_*`, пишем уведомление `import_failed`, делаем `commit`;
    - пробрасываем исходное исключение дальше (`500`).

---

## 5. REST API контракт (`/api/v1/employees/import*`)

> [!IMPORTANT]
> В `backend/src/routers/employees.py` маршруты `/import*` должны быть зарегистрированы **выше** `/{employee_id}` (или подключены отдельным роутером до `employees_router`), чтобы FastAPI не пытался парсить `"import"` как `employee_id: int`.

Все эндпоинты требуют системную роль `admin` (`Depends(require_role(SystemRole.ADMIN))`); любой активный `admin` имеет доступ ко всем сессиям импорта (создатель и подтверждающий фиксируются отдельно).

### 5.1. `GET /api/v1/employees/import/template`
- `200 OK` — бинарный `.xlsx` (`employees-import-template.xlsx`).
- `401` / `403` при отсутствии прав `admin`.

### 5.2. `POST /api/v1/employees/import/preview`
- Вход: `multipart/form-data`, обязательное поле `file` (`.xlsx` или `.csv`, ≤ 5 МБ).
- Ошибки: `413` (> 5 МБ), `422` (расширение, zip-bomb, битый файл, кодировка, отсутствуют обязательные колонки, дубли заголовков одного поля, пустой файл, > 10 000 строк данных).
- Побочные эффекты: создаётся **только** запись в `employee_imports` со `status = 'preview'`. В `employees`, `departments`, `positions`, `accounts` и `workflow_notifications` ничего не пишется.
- `200 OK` (`EmployeeImportPreviewResponse`):
  - `import_id: int`
  - `status: "preview"`
  - `file_name: str`
  - `file_size: int`
  - `total_rows: int`
  - `new_rows: int`
  - `existing_rows: int`
  - `error_rows: int`
  - `mode_stats: dict[Literal["add", "update", "merge"], EmployeeImportModeStats]` — для каждого режима `{ create, update, unchanged, skip_by_mode, error }`
  - `ignored_columns: list[str]`
  - `new_departments: list[str]`
  - `new_positions: list[str]`
  - `errors: list[EmployeeImportErrorItem]` — отсортированы по `row ASC` до обрезки `[:500]`, не более **500** записей (`{ row, full_name, tab_number, problem }`, где `full_name` формируется из доступных непустых частей ФИО либо пустая строка `""`)
  - `errors_truncated: bool`
  - `created_at: datetime`
  - `expires_at: datetime`

### 5.3. `POST /api/v1/employees/import/confirm`
- Тело JSON (`EmployeeImportConfirmRequest`): `{ "import_id": int, "mode": "add" | "update" | "merge" }`.
- Ответы:
  - `200 OK` (`EmployeeImportConfirmResponse`):
    - `import_id: int`
    - `status: "completed"`
    - `mode: "add" | "update" | "merge"`
    - `total_rows: int`
    - `created: int`
    - `updated: int`
    - `unchanged: int`
    - `skipped_by_mode: int`
    - `error_rows: int`
    - `created_departments: list[str]`
    - `created_positions: list[str]`
    - `confirmed_at: datetime`
    - `protocol_url: str` (`/api/v1/employees/import/{import_id}/protocol`)
  - `404 Not Found` — `import_id` не найден;
  - `409 Conflict` — импорт уже завершён (`completed`/`failed`), протух TTL 24 ч или применено `0` строк (во втором случае запись уже переведена в `failed` с протоколом и `import_failed`).
  - `500` — системный сбой (основная транзакция откатана, в отдельной сессии записаны `status = 'failed'` и `import_failed`).

### 5.4. `GET /api/v1/employees/import`
- Query: `status` (`preview | completed | failed`, опционально), `limit` (`1..200`, default `50`), `offset` (`>= 0`, default `0`).
- `200 OK` (`EmployeeImportListResponse`): `{ items, total, limit, offset }`, сортировка `created_at DESC, id DESC`.
- Элемент `items[]` не включает `parsed_rows` и `protocol_rows` (только метаданные и счётчики).

### 5.5. `GET /api/v1/employees/import/{import_id}`
- `200 OK` (`EmployeeImportDetailResponse`): метаданные, счётчики, `ignored_columns`, `created_departments`, `created_positions`, `error_message`, `errors[]` (отсортированы по `row ASC` до обрезки `[:500]`, не более **500** элементов; на `preview` берутся из ошибок разбора/классификации, на `completed`/`failed` — из строк `status = 'error'` в `protocol_rows`), `errors_truncated: bool`, `protocol_url: str | None` (`null` для `preview`).
- `404 Not Found` — если запись не найдена.

### 5.6. `GET /api/v1/employees/import/{import_id}/protocol`
- `404 Not Found` — запись не найдена.
- `409 Conflict` — запись находится в статусе `preview` (протокол доступен только для `completed` и `failed`).
- `200 OK`:
  - `Content-Type: text/csv; charset=utf-8`
  - `Content-Disposition: attachment; filename="employee-import-protocol-{import_id}.csv"`
  - UTF-8 с BOM (`\uFEFF`), разделитель `;`, переводы строк `\r\n`.
  - Колонки: `Строка`, `Статус`, `Табельный номер`, `Фамилия`, `Имя`, `Отчество`, `Рабочий e-mail`, `Сообщение`.
  - Значения `Статус`: `created`, `updated`, `unchanged`, `skipped`, `error`.
  - **Защита от Excel formula injection:** строковые ячейки, начинающиеся с `=`, `+`, `-`, `@`, `\t` или `\r`, экранируются ведущим апострофом `'`.

---

## 6. Событийные уведомления (`workflow_notifications`)

Используются существующие значения `WorkflowNotificationType.IMPORT_COMPLETED` и `WorkflowNotificationType.IMPORT_FAILED`:

- Получатель: администратор, выполнивший `confirm` (`confirmed_by_account_id`).
- `import_completed`: создаётся в той же транзакции, что и перевод `employee_imports` в `completed`.
  - `dedup_key`: `employee_import:{import_id}:completed`.
  - `title`: `"Импорт сотрудников завершён"` (в том числе при `created = 0, updated = 0, unchanged > 0` с пояснением в тексте).
  - `text`: краткая сводка по файлу (`file_name`, `created`, `updated`, `unchanged`, `skipped`, `errors`).
  - `link`: `"/admin/employees/import?import_id={import_id}"`.
- `import_failed`: создаётся вместе с переводом `employee_imports` в `failed` (до `409` при 0 строках или в отдельной сессии после `rollback` при `500`).
  - `dedup_key`: `employee_import:{import_id}:failed`.
  - `title`: `"Ошибка импорта сотрудников"`.
  - `text`: имя файла и причина (`error_message` или сводка ошибок).
  - `link`: `"/admin/employees/import?import_id={import_id}"`.

---

## 7. Заметки для связанного issue `#118` (`web/`)

- Заменить мок `defaultImportPreview` и клиентский генератор CSV (`import-template.ts`) на реальные вызовы `/api/v1/employees/import/*`.
- Обновить комментарий в `web/src/features/employee-import/model/import-data.ts:6` — `row` теперь реальный `1`-based номер строки файла (шапка = `1`).
- В `web/src/entities/notification/model/unified.ts:55-56` обновить подписи `import_completed` и `import_failed` (сейчас жёстко указано «Импорт календаря завершён» / «Ошибка импорта календаря») и проверить маршрут перехода для строк `73-74`.
- Учесть в UI `mode_stats` (переключение `add | update | merge` без повторной загрузки), статус `unchanged`, `ignored_columns`, `new_departments`/`new_positions`, `errors_truncated` и скачивание CSV-протокола через `/protocol`.
- После реализации `#109` и `#118` актуализировать `docs/specs/web-backend-requirements.md` §4 и `web/scenario.md` (сценарий A3).

---

## 8. План тестирования (`backend/tests/employee_import/`)

Все тесты размещаются в `backend/tests/employee_import/` (с `__init__.py` по правилам `AGENTS.md`):
- **Шаблон:** `GET /template` возвращает валидный `.xlsx` с 8 каноническими заголовками и текстовым форматом `@` на колонке `Табельный номер`.
- **Парсинг и валидация файла:** `.xlsx` и `.csv` (`UTF-8`, `UTF-8-SIG`, `CP1251`, разделители `;` и `,`), произвольный порядок колонок, алиасы `E-mail`/`Email`, дубль заголовков одного поля → `422`, отсутствие обязательных колонок → `422`, отсутствие алиаса `Основной отпуск, дней` → `422`, лишние колонки в `ignored_columns`, пустые строки пропускаются с сохранением `1`-based `row`, числовые `tab_number` без `.0`, `bool`/дробные `annual_vacation_days` → ошибка строки, `413` при > 5 МБ, `422` при > 10 000 строк, защита от zip-bomb.
- **Дубли и сопоставление:** дубли внутри файла помечают все участвующие строки (включая строки с параллельной ошибкой другого поля); приоритет `tab_number` → `email`; конфликт двух разных сотрудников → `error`; пустые опциональные ячейки сохраняют значения при `update`/`merge`; `annual_vacation_days` default `28` при создании и диапазон `0..366`.
- **Архив и справочники:** архивные сотрудники пропускаются в `add` и обновляются в `update`/`merge` с сохранением `is_active = false`; `departments`/`positions` ищутся по `LOWER(name)` включая архивные без авто-разархивации, не создаются на `preview` и создаются только на `confirm` (только для реально применяемых строк); сохранение регистра справочника не даёт ложный `updated`.
- **`unchanged` и `Account.email`:** отсутствие пустого `UPDATE` и неизменный `updated_at`; `created = 0, updated = 0, unchanged > 0` завершается как `completed` + `import_completed`; смена `email` синхронизирует связанную `Account.email`; конфликт с другой `Account` → `error`.
- **Режимы и `mode_stats`:** корректный расчёт `add`, `update`, `merge` в `preview` и фактическое применение в `confirm`.
- **Жизненный цикл `employee_imports`, гонки и ошибки:** отсутствие записи в основные таблицы на `preview`; `409` при повторном `confirm` и при истёкшем TTL 24 ч; построчная перепроверка дрейфа БД на `confirm`; `0` строк к применению (`created + updated + unchanged == 0`) → `commit` `failed` + `protocol_rows` + `import_failed` до выброса `409`; имитация системного сбоя БД → `rollback` + отдельная сессия для `failed` и `import_failed`; очистка `parsed_rows = NULL` при переходе в `completed`/`failed`.
- **Ограничения ответов и протокол:** обрезка `errors[]` до `500` + `errors_truncated` при полном CSV-протоколе; CSV (BOM `\uFEFF`, `;`, экранирование формул Excel `'`, `409` для `preview`).
- **Журнал, RBAC и маршруты:** `GET /import` (пагинация, фильтр `status`), `GET /import/{id}`, `401`/`403` для `employee` и `manager`, доступ другого `admin`, корректный приоритет маршрутов `/import*` над `/{employee_id}`.
