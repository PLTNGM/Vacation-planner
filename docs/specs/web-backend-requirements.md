# Требования к подключению бэкенда: календарь, отчёты, диаграмма Ганта и импорт сотрудников

Документ фиксирует, какие контракты API использует веб-интерфейс сейчас и что требуется от бэкенда для полноценной работы разделов.

## 1. Производственный календарь (A6–A7)

**Статус:** фронтенд подключён к реальным эндпоинтам.

Используемые запросы:
- `GET /api/v1/calendar?year=YYYY` — возвращает `200` и `{ years, days }` даже для пустого года. В `days` для типа `holiday` обязательно непустое поле `title: string`; `source` — `manual` или `xml_import`; `day_type` — `holiday | day_off | shortened | working_day`.
- `POST /api/v1/calendar/days` — создание исключения (`201`, `409` при дубле даты, `422` при нарушении правил); тело принимает `title` вместо `holiday_id`.
- `PATCH /api/v1/calendar/days/{day_date}` — обновление; источник всегда становится `manual`; при смене типа с `holiday` на другой `title` сбрасывается в `null`.
- `DELETE /api/v1/calendar/days/{day_date}` — `204`; `404`, если дня нет.
- `POST /api/v1/calendar/import` — `multipart/form-data` с полем `file`, query-параметры `expected_year`, `overwrite_manual`; `413` при файле > 1 МБ; `422` со списком `detail: ValidationIssue[]`; в ответе обязательны `created`, `updated`, `deleted`, `skipped_manual`, `skipped_manual_dates`, `xml_date`, `imported_at`, `year`. Секция `<holidays>` вынесена на сервер как источник `title` и не создаёт отдельной сущности.
- `DELETE /api/v1/calendar/years/{year}` — очистка ревизии года (`204`, `404`, `422`).
- Отдельного API/таблицы справочника праздников нет.

Правила валидации, которые фронтенд проверяет до запроса и ожидает от бэкенда:
- `day_off` запрещён для субботы и воскресенья;
- `working_day` запрещён для понедельника–пятницы;
- для `holiday` обязательно непустое `title` (до 255 символов); для остальных типов `title` должен быть `null`;
- `transferred_from` не может совпадать с `day_date`;
- `note` не длиннее 255 символов.

## 2. Отчёты и выгрузка (A10, R7)

**Статус:** список/предпросмотр и выгрузка подключены к API; журнал выгрузок пока хранится локально в браузере.

Используемые запросы:
- `GET /api/v1/reports/vacation-schedule.xlsx` (роль `manager+`):
  - query: `year` (обязательный, 1900–2100), `control_group_id?`, `department?`, `status` (повторяемый параметр: `approved`, `pending`, ...; если не передан — только `approved`);
  - `200`: `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `Content-Disposition: attachment; filename="vacation-schedule-{year}.xlsx"`; фронтенд читает имя файла из `Content-Disposition`;
  - `404` при несуществующей контрольной группе, `422` при невалидных параметрах.
- Для построения предпросмотра на клиенте используются:
  - `GET /api/v1/employees?status=all&limit=200&offset=...` — нужны и активные, и архивные сотрудники (выгрузка включает архивных);
  - `GET /api/v1/vacation-requests?date_from=YYYY-01-01&date_to=YYYY-12-31&limit=200&offset=...` — нужны заявки всех статусов, пересекающиеся с годом;
  - `GET /api/v1/control-groups?status=all&limit=200&offset=...`;
  - `GET /api/v1/control-groups/{group_id}?include_archived=true` — для фильтра по контрольной группе (включая архивных участников).

Требования и ограничения:
- фильтр `status` в `GET /vacation-requests` сейчас не поддерживает массив статусов; фронтенд запрашивает все статусы и фильтрует локально — при росте данных желательно добавить повторяемый `status`;
- порядок строк предпросмотра повторяет правила выгрузки: подразделение (пустые в конце), фамилия, имя, отчество, `employee_id`, дата начала, `request_id`;
- для шаблона 1С сейчас один вариант `1С: ЗУП 3.1`; отдельного API шаблонов нет;
- журнал выгрузок хранится в `localStorage` (`vacation-planner:reports:export-journal`). Для общего журнала на сервере нужен API, например `GET /api/v1/reports/exports` и запись после успешной генерации (дата, автор, параметры, имя файла, размер).

## 3. Диаграмма Ганта (C5, R2, R3)

**Статус:** фронтенд подключён к `GET /api/v1/control-groups/{group_id}/gantt`; в «Обзоре» доступен переключатель «Обзор | Диаграмма».

Используемые запросы:
- `GET /api/v1/control-groups/{group_id}/gantt?year=YYYY&status=approved&status=pending`:
  - `year` обязателен (1900–2100); `status` повторяемый, по умолчанию `pending` и `approved`;
  - `200`: `ControlGroupGanttResponse`: `control_group_id`, `control_group_name`, `is_active`, `year`, `statuses`, `members[]`, `collisions[]`;
  - `member`: `employee_id`, `full_name`, `is_active`, `primary_color`, `roles[]`, `vacations[]`, `compliance`;
  - `vacations[]`: `request_id`, `start_date`, `end_date`, `display_start_date`, `display_end_date`, `status`, `calendar_days`, `vacation_days`, `excluded_holidays`, `working_days`, `unverified_years`;
  - `collisions[]`: `role_id`, `role_name`, `role_color`, `kind` (`collision | no_backup`), `severity` (`potential | confirmed | warning`), `start_date`, `end_date`, `working_days_count`, `active_role_members_count`, `participants[]`;
  - `404` — группа не найдена; архивная группа возвращает `200` с историческими участниками и пустыми коллизиями.
- Для маркеров праздников и выходных используется `GET /api/v1/calendar?year=YYYY`.

Требования к тестам диаграммы Ганта:
- фронтенд-тесты (`AdminDashboardPage.test.tsx`) проверяют переключатель «Обзор | Диаграмма», загрузку групп, отображение полос/коллизий, тултип коллизии и переключение масштаба «Месяц»;
- бэкенд-тесты должны покрывать: сортировку участников, выбор `primary_color`, фильтрацию по `status`, обрезку `display_start_date/display_end_date` по границам года без обрезки `calendar_days/vacation_days`, коллизии `confirmed`/`potential`/`no_backup`, `compliance`, архивные группы и `404/422`;
- для интеграционных UI-тестов желательно иметь тестовые данные (группы, сотрудники, заявки в статусах `pending`/`approved`, коллизии) в seed-сценарии.

## 4. Импорт сотрудников (A3)

**Статус:** интерфейс работает на демонстрационных данных; реальный парсинг файла не подключён.

Сейчас при выборе любого валидного `.xlsx`/`.csv` подставляется `defaultImportPreview` (248 строк, 21 новая, 218 обновляемых, 9 ошибок) — это мок. Скачивание шаблона также формируется на клиенте.

Для подключения бэкенда требуются:
- `POST /api/v1/employees/import/preview` (`multipart/form-data`, поле `file`) — разбор `.xlsx`/`.csv`, проверка колонок и строк, возврат статистики (`total_rows`, `new_rows`, `updated_rows`, `error_rows`, `errors[]` с номером строки, ФИО, табельным номером и текстом ошибки) и режима (`add | update | merge`);
- `POST /api/v1/employees/import/confirm` — применение импорта с выбранным режимом, возврат итогов и протокола;
- при необходимости `GET /api/v1/employees/import/template` — выдача шаблона `.xlsx` с сервера;
- ограничения: файл до 5 МБ, форматы `.xlsx`/`.csv`, дубли email и табельного номера, обязательные ФИО/email, корректная норма отпуска.
