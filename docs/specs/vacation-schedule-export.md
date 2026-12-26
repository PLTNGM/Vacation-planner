# Спецификация модуля «Выгрузка графика отпусков в Excel для 1С и кадровые реквизиты сотрудников»

Документ фиксирует архитектуру, миграцию БД PostgreSQL, расширение API сотрудников, формат `.xlsx`-отчёта для 1С, REST API контракт и декомпозицию на тикеты для шага 6.

Связанные документы:
- [GLOSSARY.md](../../GLOSSARY.md) — словарь доменных терминов (**Табельный номер**, **Подразделение**, **Должность**);
- [0002-employee-role-matrix-model.md](../adr/0002-employee-role-matrix-model.md) — модель сотрудников и ролевой матрицы;
- [0003-vacation-balance-ledger-and-request-lifecycle.md](../adr/0003-vacation-balance-ledger-and-request-lifecycle.md) — сквозной журнал баланса и заявки на отпуск;
- [0005-excel-1c-export-and-employee-hr-fields.md](../adr/0005-excel-1c-export-and-employee-hr-fields.md) — ADR по формату Excel для 1С и кадровым полям сотрудников;
- [employees-and-roles.md](./employees-and-roles.md) — базовая спецификация справочника сотрудников.

---

## 1. Границы задачи

### В рамках модуля
- Расширение модели `Employee` (`employees`), Alembic-миграции, Pydantic-схем и эндпоинтов `/api/v1/employees` полями `tab_number`, `department`, `position` (все опциональные, `NULL` по умолчанию).
- Поддержка фильтрации `GET /api/v1/employees` по `department` и расширение поиска `q` на `tab_number`, `department`, `position`.
- Сервис генерации `.xlsx`-книги (на базе `openpyxl`):
  - шаблон по умолчанию `1c-zup-3.1` — два листа: плоский лист `График отпусков` (14 колонок для импорта в 1С) и лист `Сводка` (метаданные + агрегаты по подразделениям и сотрудникам);
  - шаблон `t-7` (`#110`) — один табличный лист `График отпусков` по графам унифицированной формы № Т-7 (8 физических столбцов, объединённая шапка `Отпуск`: `с`, `по`, `дней`).
- Endpoint `GET /api/v1/reports/vacation-schedule.xlsx` с фильтрами `year`, `control_group_id`, `department`, `status`, `template` (`1c-zup-3.1 | t-7`).
- Endpoint серверной сверки формата `GET /api/v1/reports/vacation-schedule/format-check` для шаблона `1c-zup-3.1` (`#111`).

### Вне рамок модуля
- Поле `manager_id` и иерархия руководителей.
- Отдельные таблицы-справочники подразделений и должностей (`departments`, `positions`). *(Пересмотрено в ADR 0008 / ADR 0009.)*
- Реквизитная шапка утверждения и блок подписей в печатной форме Т-7.
- Массовый импорт сотрудников из Excel (сценарий A3). *(Реализован отдельно в `#109` / PR `#130`.)*
- Поле `vacation_type` в `vacation_requests` (в выгрузке используется константа `Ежегодный оплачиваемый`).
- Клиентский интерфейс `web/` (переключение карточки сверки `#120` на `format-check` вынесено в отдельный PR).

### Новая зависимость (`backend/pyproject.toml`)
- `openpyxl` — генерация `.xlsx` в памяти (`BytesIO`) и чтение в интеграционных тестах.
- Для строгой проверки `mypy --strict` при отсутствии готовых type stubs в `dev`-группу добавляется `types-openpyxl` (либо типизированная обёртка при необходимости).

---

## 2. Изменения схемы базы данных (PostgreSQL + SQLAlchemy 2.0)

В таблицу `employees` добавляются три nullable-колонки без изменения существующих полей и ограничений:

| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `tab_number` | `VARCHAR(50)` | `NULL`, `CHECK (tab_number IS NULL OR btrim(tab_number) <> '')` | Табельный номер сотрудника в 1С |
| `department` | `VARCHAR(150)` | `NULL`, `CHECK (department IS NULL OR btrim(department) <> '')` | Название подразделения кадрового учёта |
| `position` | `VARCHAR(150)` | `NULL`, `CHECK (position IS NULL OR btrim(position) <> '')` | Штатная должность сотрудника |

**Новые индексы:**
- `uq_employees_lower_tab_number`: `CREATE UNIQUE INDEX uq_employees_lower_tab_number ON employees (LOWER(tab_number)) WHERE tab_number IS NOT NULL` — глобальная регистронезависимая уникальность непустого табельного номера по всей таблице (включая архивных сотрудников).
- `ix_employees_lower_department`: `CREATE INDEX ix_employees_lower_department ON employees (LOWER(department)) WHERE department IS NOT NULL` — ускорение фильтрации по подразделению в списке сотрудников и выгрузке отчёта.

Существующие таблицы `control_groups`, `roles`, `group_role_assignments`, `vacation_requests` и `vacation_balance_entries` не изменяются.

---

## 3. Бизнес-правила: кадровые поля сотрудников

### 3.1. Нормализация, валидация и `PATCH`
- `tab_number`: обрезается `.strip()`, пустая строка нормализуется в `None` (`NULL`), максимальная длина `50` символов; длина > `50` → `422 Unprocessable Entity`.
- `department` и `position`: обрезаются `.strip()`, пустая строка нормализуется в `None` (`NULL`), максимальная длина `150` символов; длина > `150` → `422 Unprocessable Entity`.
- В `PATCH /api/v1/employees/{employee_id}`:
  - если поле не передано в JSON, текущее значение в БД сохраняется;
  - если передан явный `null` (`"tab_number": null`, `"department": null`, `"position": null`), значение в БД сбрасывается в `NULL` (проверка через `model_fields_set`).

### 3.2. Конфликты уникальности (`409 Conflict`)
- При `POST /api/v1/employees` и `PATCH /api/v1/employees/{employee_id}` попытка задать `tab_number`, уже занятый другим сотрудником (с учётом `LOWER(tab_number)`, включая архивных `is_active = false`), отклоняется с `409 Conflict` и понятным сообщением о конфликте табельного номера.
- Конфликт по `LOWER(email)` по-прежнему возвращает `409 Conflict` с сообщением о конфликте `email` (обработчик `IntegrityError` обязан различать оба ограничения).

### 3.3. Поиск и фильтрация в `GET /api/v1/employees`
- Новый query-параметр `department: str | None = None`: после `.strip()`, если непустой, добавляет условие `LOWER(employees.department) = LOWER(:department)` (точное регистронезависимое совпадение).
- Query-параметр `q`: подстрочный поиск `ILIKE` расширяется на `tab_number`, `department` и `position` в дополнение к `last_name`, `first_name`, `middle_name`, `email` и полному ФИО.

---

## 4. Бизнес-правила: выгрузка графика отпусков `.xlsx`

### 4.1. Правила отбора данных
- **Временной охват (`year`):** обязательный параметр в диапазоне `1900..2100`. Включаются все заявки, календарный период которых пересекается с выбранным годом: `start_date <= date(year, 12, 31) AND end_date >= date(year, 1, 1)`. Даты и снэпшоты дней (`calendar_days`, `vacation_days`, `excluded_holidays`) выгружаются **как есть, без обрезки по 31 декабря**.
- **Статус заявки (`status`):** опциональный повторяемый query-параметр (`list[VacationRequestStatus]`). Если не передан или передан пустой список — по умолчанию используется `["approved"]`; дубликаты убираются с сохранением порядка. Для роли `manager` статус `draft` всегда исключается из выборки отчёта (`exclude_drafts = True`): если `manager` явно передал только `status=draft` и эффективный список статусов опустел, возвращается пустая выборка (без тихой подмены на `approved`).
- **Контрольная группа (`control_group_id`):** опциональный `int >= 1`. Если группа с таким ID не найдена в БД → `404 Not Found` (архивная группа `is_active = false` допустима и не вызывает ошибку). При указании `control_group_id` в выборку попадают только заявки сотрудников, состоящих в этой группе (`EXISTS` по `group_role_assignments`).
- **Подразделение (`department`):** опциональный `str`. После `.strip()`, если непустой, фильтрует сотрудников по `LOWER(employees.department) = LOWER(:department)`. Если подходящих сотрудников нет — возвращается пустой `.xlsx` (`200 OK`).
- **Архивные сотрудники:** включаются в выгрузку на общих основаниях, если их заявки удовлетворяют выбранным фильтрам (год, статус, группа, подразделение).
- **Сортировка строк на листе «График отпусков»:**
  `LOWER(employees.department) ASC NULLS LAST`, `employees.last_name ASC`, `employees.first_name ASC`, `COALESCE(employees.middle_name, '') ASC`, `employees.id ASC`, `vacation_requests.start_date ASC`, `vacation_requests.id ASC`.
- **Запросы без N+1:** заявки с данными сотрудника, активные группы/роли (`group_role_assignments` + `control_groups` + `roles`), годовые начисления за `year` и текущие агрегаты баланса (`get_balance_aggregates`) загружаются пакетно.

### 4.2. Сериализация `M:N` контрольных групп и ролей
- Для каждого сотрудника из выборки выбираются все его **активные** контрольные группы (`control_groups.is_active = true`) и роли в них, отсортированные по `LOWER(control_groups.name) ASC, control_groups.id ASC, LOWER(roles.name) ASC, roles.id ASC`.
- Формат значения ячейки: `Группа 1 (Роль 1, Роль 2); Группа 2 (Роль 3)`.
- Если сотрудник не состоит ни в одной активной группе, ячейка остаётся пустой (`""`).
- При активном фильтре `control_group_id` правило не меняется: для единообразия выводятся все активные группы сотрудника.

### 4.3. Структура книги `.xlsx`

#### Лист 1: `График отпусков` (машиночитаемый для 1С)
- Без объединённых ячеек, без промежуточных/итоговых строк внутри таблицы.
- Строка `1`: заголовки (полужирный шрифт, заливка, перенос по словам), закреплена область `freeze_panes = "A2"`, включён автофильтр по диапазону `A1:N{N+1}` (при 0 строках данных — `A1:N1`).
- Колонки (строгий порядок):

| № | Заголовок колонки | Тип в Excel / Формат | Источник / Правило формирования |
| --- | --- | --- | --- |
| 1 | `Табельный номер` | Текст (`@`) | `employee.tab_number` или `""` |
| 2 | `ФИО` | Текст | `employee.full_name` |
| 3 | `Подразделение` | Текст | `employee.department` или `""` |
| 4 | `Должность` | Текст | `employee.position` или `""` |
| 5 | `Контрольные группы (роли)` | Текст | Строка по правилам п. 4.2 |
| 6 | `Вид отпуска` | Текст | Фиксированная строка `"Ежегодный оплачиваемый"` |
| 7 | `Дата начала` | Дата (`DD.MM.YYYY`) | Нативный `date` из `request.start_date` |
| 8 | `Дата окончания` | Дата (`DD.MM.YYYY`) | Нативный `date` из `request.end_date` |
| 9 | `Календарных дней` | Целое (`0`) | `request.calendar_days` |
| 10 | `Списываемых дней` | Целое (`0`) | `request.vacation_days` |
| 11 | `Исключено праздников` | Целое (`0`) | `request.excluded_holidays` |
| 12 | `Статус заявки` | Текст | `approved` → `Согласована`, `pending` → `На согласовании`, `rejected` → `Отклонена`, `cancelled` → `Отменена` |
| 13 | `Статус сотрудника` | Текст | `true` → `Активен`, `false` → `В архиве` |
| 14 | `Комментарий` | Текст | `request.comment` или `""` |

#### Лист 2: `Сводка`
Строится **строго по выборке заявок и сотрудников первого листа** (при `0` заявок обе таблицы содержат только заголовки).

1. **Блок параметров выгрузки** (верхние строки):
   - `Год`: выбранный `year`
   - `Статусы заявок`: перечень применённых статусов (на русском через запятую)
   - `Контрольная группа`: название группы (или `Все`)
   - `Подразделение`: переданный фильтр (или `Все`)
   - `Сформировано`: дата и время генерации в UTC (`YYYY-MM-DD HH:MM UTC`)
2. **Таблица 1 — «По подразделениям»** (сортировка по `LOWER(Подразделение) ASC`, группа `Без подразделения` всегда последней):
   - `Подразделение` (`employee.department` или `"Без подразделения"`)
   - `Сотрудников` (число уникальных сотрудников в выборке по подразделению)
   - `Заявок` (число заявок)
   - `Календарных дней` (сумма `calendar_days`)
   - `Списываемых дней` (сумма `vacation_days`)
3. **Таблица 2 — «По сотрудникам»** (сортировка как на листе 1: подразделение → ФИО → `employee_id`):
   - `Табельный номер`
   - `ФИО`
   - `Подразделение` (`employee.department` или `""`)
   - `Должность` (`employee.position` или `""`)
   - `Статус сотрудника` (`Активен` / `В архиве`)
   - `Заявок`
   - `Календарных дней`
   - `Списываемых дней`
   - `Годовая норма` (`employee.annual_vacation_days`)
   - `Начислено за {year}` (сумма `days_delta` по `entry_type = 'annual_accrual'` и `accrual_year = year`, или `0`)
   - `Текущий доступный баланс` (`available_balance` из `get_balance_aggregates`, или `0`)

### 4.4. Печатная форма № Т-7 (`template=t-7`, `#110`)
- Используются те же правила отбора данных, `responsibility_scope`, детерминированная сортировка и запрет обрезки переходящих периодов (п. 4.1).
- В книге создаётся **один** лист `График отпусков` без реквизитной шапки утверждения/подписей и без листа `Сводка`.
- Контрольные группы, роли, вид отпуска, статусы заявок/сотрудников, `vacation_days` и `excluded_holidays` не выгружаются.
- Шапка двустрочная (8 физических столбцов, 6 логических граф Т-7), с переносом по словам, заливкой/жирным шрифтом и границами ячеек таблицы:

| Колонка | Объединение шапки | Заголовок | Тип в Excel / Формат | Источник / Правило формирования |
| --- | --- | --- | --- | --- |
| `A` | `A1:A2` | `Табельный номер` | Текст (`@`) | `employee.tab_number` или `""` |
| `B` | `B1:B2` | `Фамилия И.О.` | Текст | `last_name` + инициалы без пробела (`Иванов И.И.`, без отчества `Иванов И.`) |
| `C` | `C1:C2` | `Структурное подразделение` | Текст | `employee.department` или `""` |
| `D` | `D1:D2` | `Должность (специальность, профессия)` | Текст | `employee.position` или `""` |
| `E` | `E1:G1` (`Отпуск`), `E2` | `с` | Дата (`DD.MM.YYYY`) | Нативный `date` из `period.start_date` |
| `F` | `E1:G1` (`Отпуск`), `F2` | `по` | Дата (`DD.MM.YYYY`) | Нативный `date` из `period.end_date` |
| `G` | `E1:G1` (`Отпуск`), `G2` | `дней` | Целое (`0`) | `period.calendar_days` |
| `H` | `H1:H2` | `Примечание` | Текст | `request.comment` или `""` |

- `freeze_panes = "A3"`, автофильтр на строке 2: `A2:H{N+2}` (при `0` строках данных — `A2:H2`).
- При пустой выборке возвращается `200 OK` с двустрочной шапкой.

### 4.5. Запись шаблона в журнал выгрузок (`export_journal`)
- Миграция БД не требуется: колонка `export_journal.template` (`VARCHAR(50) NOT NULL`, без `CHECK`) вмещает обе подписи.
- Для `template=1c-zup-3.1` сохраняется `"1С: ЗУП 3.1"`, имя файла `vacation-schedule-{year}.xlsx`, в `download_url` параметр `template` не добавляется (обратная совместимость).
- Для `template=t-7` сохраняется `"Унифицированная форма № Т-7"`, имя файла `vacation-schedule-t7-{year}.xlsx`, в `download_url` обязательно добавляется `template=t-7`.

### 4.6. Серверная сверка формата 1С: ЗУП 3.1 (`format-check`, `#111`)
- Read-only проверка выполняется по той же отфильтрованной выборке заявок и в том же `responsibility_scope`, что и скачивание `.xlsx`; запись в `export_journal` **не создаётся**.
- Поддерживается только `template=1c-zup-3.1`; передача `template=t-7` или неизвестного кода возвращает `422 Unprocessable Entity`.
- Текущие правила формата `1c-zup-3.1` сохраняются без изменений: 14 колонок + лист `Сводка`, нативный `date` с `number_format = "DD.MM.YYYY"`, `tab_number` с `@`, пустые строковые поля записываются как `""` (при обратном чтении пустых ячеек `openpyxl` возвращает `None`).
- Проверки (`checks[]`, `status: "ok" | "warning"`):
  1. `structure` — `14` колонок листа `График отпусков` и лист `Сводка` (`ok`).
  2. `hr` — незаполненные `tab_number`, `department`, `position` (`warning` при наличии пропусков; каждое пустое поле добавляется в `issues[]`).
  3. `periods` — `start_date <= end_date`, `calendar_days > 0`, `vacation_days >= 0`, `excluded_holidays >= 0` (`warning` при нарушениях; в `issues[]` не включается).
  4. `statuses` — присутствие всех статусов в `REQUEST_STATUS_LABELS` (`warning` при неизвестном статусе).
- `issues[]` содержит только пропуски кадровых полей (`field`: `"tab_number" | "department" | "position"` в `snake_case`, `row_key`: `"{request_id}-{period_id}"`).
- `issues_count = len(issues)`; `is_ok = all(check.status == "ok" for check in checks)`.

---

## 5. REST API и OpenAPI-контракт

### 5.1. Обновлённые схемы сотрудников

```text
EmployeeCreate:
  ... (существующие поля)
  tab_number: str | None = None (max_length=50, stripped -> None if empty)
  department: str | None = None (max_length=150, stripped -> None if empty)
  position: str | None = None (max_length=150, stripped -> None if empty)

EmployeeUpdate:
  ... (существующие поля)
  tab_number: str | None = None (max_length=50, stripped -> None if empty)
  department: str | None = None (max_length=150, stripped -> None if empty)
  position: str | None = None (max_length=150, stripped -> None if empty)

EmployeeResponse:
  ... (существующие поля)
  tab_number: str | None
  department: str | None
  position: str | None
```

Также обновляется `GET /api/v1/employees`: добавляется query-параметр `department: str | None = None`.

### 5.2. Эндпоинты отчётов

| Метод и путь | Тег | Назначение | Параметры Query | Коды ответов |
| --- | --- | --- | --- | --- |
| `GET /api/v1/reports/vacation-schedule.xlsx` | `reports` | Скачать график отпусков в `.xlsx` (`1c-zup-3.1` или `t-7`) | `year: int (1900..2100)`, `control_group_id: int \| None`, `department: str \| None`, `status: list[VacationRequestStatus] \| None`, `template: ReportTemplate = "1c-zup-3.1"` | `200`, `401`, `403`, `404`, `422` |
| `GET /api/v1/reports/vacation-schedule/format-check` | `reports` | Серверная сверка выборки с форматом `1c-zup-3.1` (без записи в журнал) | `year: int (1900..2100)`, `control_group_id: int \| None`, `department: str \| None`, `status: list[VacationRequestStatus] \| None`, `template: ReportTemplate = "1c-zup-3.1"` | `200`, `401`, `403`, `404`, `422` |

`ReportTemplate` — строгий `StrEnum` со значениями `"1c-zup-3.1"` и `"t-7"`. Неизвестное значение `template` в обоих эндпоинтах возвращает `422 Unprocessable Entity`; в `format-check` значение `"t-7"` также возвращает `422`.

**Заголовки ответа `200 OK` для `vacation-schedule.xlsx`:**
- `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`
- `Content-Disposition: attachment; filename="vacation-schedule-{year}.xlsx"` (для `1c-zup-3.1`)
- `Content-Disposition: attachment; filename="vacation-schedule-t7-{year}.xlsx"` (для `t-7`)

**Ответ `200 OK` для `vacation-schedule/format-check`:**
```json
{
  "columns_count": 14,
  "sheets": ["График отпусков", "Сводка"],
  "rows_count": 1,
  "issues_count": 1,
  "is_ok": false,
  "issues": [
    {
      "row_key": "10-100",
      "employee_name": "Кузнецова Анна Ивановна",
      "field": "tab_number",
      "field_label": "табельный номер"
    }
  ],
  "checks": [
    {
      "id": "structure",
      "label": "Структура и заголовки",
      "status": "ok",
      "detail": "Лист «График отпусков»: 14 колонок в порядке шаблона · лист «Сводка»"
    },
    {
      "id": "hr",
      "label": "Кадровые поля",
      "status": "warning",
      "detail": "Не заполнено: табельный номер — 1"
    },
    {
      "id": "periods",
      "label": "Периоды и дни",
      "status": "ok",
      "detail": "Даты в формате ДД.ММ.ГГГГ, дни — целые числа"
    },
    {
      "id": "statuses",
      "label": "Статусы и вид отпуска",
      "status": "ok",
      "detail": "Вид отпуска «Ежегодный оплачиваемый» · статусы переводятся в подписи 1С"
    }
  ]
}
```

---

## 6. Требования к тестированию

Тесты организуются по правилам `AGENTS.md`:
- расширение кадровых полей и фильтров сотрудников — в `backend/tests/employees/`;
- генерация и контракт `.xlsx`-выгрузки — в новой папке `backend/tests/vacation_schedule_export/` (с обязательным `__init__.py`).

Все тесты работают через `AsyncClient` поверх тестовой PostgreSQL без моков SQLAlchemy-сессий; содержимое `.xlsx` разбирается и проверяется через `openpyxl.load_workbook(BytesIO(response.content))`.

---

## 7. Декомпозиция на тикеты

Epic-issue: `#34`.

### Тикет 1 (`#35`). Кадровые реквизиты сотрудников (`tab_number`, `department`, `position`), поиск и фильтр по подразделению
- **User Story:** Как администратор планирования, я хочу хранить в карточке **Сотрудника** **Табельный номер**, **Подразделение** и **Должность**, фильтровать список по подразделению и искать по новым полям, чтобы поддерживать штат 200+ человек и готовить данные для 1С без поломки существующего API.
- **Зависимости:** нет (можно начинать сразу).
- **Объём работ:**
  - миграция Alembic для `employees` (`tab_number`, `department`, `position`, `CHECK`-ограничения, `uq_employees_lower_tab_number`, `ix_employees_lower_department`);
  - обновление ORM-модели `Employee`, Pydantic-схем (`EmployeeCreate`, `EmployeeUpdate`, `EmployeeResponse`), сервиса `employees.py` (`q`, `department`) и роутера `employees.py` (сброс через `null` в `PATCH`, различение конфликтов `email` и `tab_number` с `409`);
  - сквозные HTTP-тесты в `backend/tests/employees/` (обратная совместимость, нормализация и сброс через `null`, `409` при дубле `tab_number` без учёта регистра включая архивных, `422` на превышение длины, фильтр `department` и поиск `q`).

### Тикет 2 (`#36`). Эндпоинт выгрузки плоского графика отпусков для 1С в `.xlsx`
- **User Story:** Как кадровик или администратор, я хочу скачивать через `GET /api/v1/reports/vacation-schedule.xlsx` плоский график отпусков для 1С с фильтрами по году, контрольной группе, подразделению и статусу, чтобы импортировать периоды отпусков без ручной пересборки файла.
- **Зависимости:** блокируется `#35`.
- **Объём работ:**
  - добавление `openpyxl` (и type stubs для `mypy --strict`) в `backend/pyproject.toml` и `uv.lock`;
  - пакетная выборка без N+1 (пересечение с `year`, активные группы/роли `M:N`, детерминированная сортировка);
  - генерация листа `График отпусков` (14 колонок, `freeze_panes`, `auto_filter`, нативные даты `ДД.ММ.ГГГГ`, без объединённых ячеек, сериализация `M:N` групп/ролей в формат `Группа 1 (Роль 1, Роль 2); Группа 2 (Роль 3)`);
  - роутер `backend/src/routers/reports.py` (`GET /api/v1/reports/vacation-schedule.xlsx`), регистрация в `main.py`, проверка `404` для несуществующей группы, заголовки ответа, пустой `.xlsx` со статусом `200 OK` при 0 строках;
  - сквозные HTTP-тесты в `backend/tests/vacation_schedule_export/` с проверкой файла через `openpyxl`.

### Тикет 3 (`#37`). Лист «Сводка» в `.xlsx`-выгрузке графика отпусков
- **User Story:** Как кадровик или руководитель, я хочу получать вторым листом `.xlsx`-выгрузки сводку по параметрам отчёта, подразделениям и сотрудникам (с годовой нормой, начислением за год и текущим доступным балансом), чтобы сразу контролировать итоговые цифры по выборке первого листа.
- **Зависимости:** блокируется `#36`.
- **Объём работ:**
  - добавление листа `Сводка` в генератор `.xlsx` строго по выборке первого листа (блок параметров выгрузки в UTC, таблица «По подразделениям» с группой `Без подразделения` в конце, таблица «По сотрудникам»);
  - пакетная загрузка годовых начислений (`annual_accrual` за `year`) и сквозного баланса через `get_balance_aggregates` (`0` при отсутствии записей);
  - расширение сквозных HTTP-тестов в `backend/tests/vacation_schedule_export/` для проверки второго листа, согласованности агрегатов между листами, группы `Без подразделения`, нулевых балансов и пустой выборки.

### Тикет 4 (`#110`). Генерация печатной формы Т-7 в Excel
- **Связано (web):** `#119`.
- **Объём работ:**
  - `StrEnum` `ReportTemplate` (`1c-zup-3.1 | t-7`, по умолчанию `1c-zup-3.1`), строгий `422` на неизвестное значение;
  - генератор листа `График отпусков` для `t-7` по п. 4.4 (`A1:H{N+2}`, объединённая шапка `Отпуск` → `с`, `по`, `дней`, `Фамилия И.О.`, `calendar_days`, `comment`, `freeze_panes = "A3"`, автофильтр `A2:H{N+2}`, `200 OK` на пустой выборке, без обрезки переходящих периодов);
  - имя файла `vacation-schedule-t7-{year}.xlsx`, подпись `"Унифицированная форма № Т-7"` в `export_journal.template` и `template=t-7` в `download_url`;
  - тесты в `backend/tests/vacation_schedule_export/` и `backend/tests/export_journal/`.

### Тикет 5 (`#111`). Сверка и адаптация формата выгрузки под 1С: ЗУП 3.1
- **Связано (web):** `#120`.
- **Объём работ:**
  - исправление обработки `status=draft` для `manager`: пустая выборка без тихой подмены на `approved` (при сохранении `exclude_drafts = True`);
  - добавление `request_id` и `period_id` в `VacationScheduleExportRow` (для `row_key = "{request_id}-{period_id}"`; прямых конструкторов в тестах нет);
  - endpoint `GET /api/v1/reports/vacation-schedule/format-check` по п. 4.6 и п. 5.2 (`manager+`, тот же `responsibility_scope`, без записи в `export_journal`, `template=t-7` → `422`, `checks[].status: "ok" | "warning"`, `issues[].field` в `snake_case`, `issues` только по кадровым полям, `is_ok` = все проверки `ok`);
  - переключение карточки `#120` в `web/` на `format-check` вынесено в отдельный PR;
  - тесты в `backend/tests/vacation_schedule_export/` (структура, `hr`-пропуски, `periods`, `statuses`, `scope`, `401/403/404/422`, отсутствие записи в `export_journal`, `manager` + `status=draft`).
