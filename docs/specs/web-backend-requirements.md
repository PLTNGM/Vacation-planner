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

**Статус:** список/предпросмотр и выгрузка подключены к API; журнал выгрузок серверный (`GET /api/v1/reports/export-journal`). В интерфейсе подготовлен выбор шаблонов выгрузки `1c-zup-3.1` и `t-7` (issue #119): `template` уже передаётся в запросе, для шаблона Т-7 требуется реализация backend (issue #110).

Используемые запросы:
- `GET /api/v1/reports/vacation-schedule.xlsx` (роль `manager+`):
  - query: `year` (обязательный, 1900–2100), `control_group_id?`, `department?`, `status` (повторяемый параметр: `approved`, `pending`, ...; если не передан — только `approved`), `template?` (`1c-zup-3.1 | t-7`; фронтенд всегда передаёт код выбранного шаблона явно, по умолчанию `1c-zup-3.1`);
  - `template=1c-zup-3.1` — текущий плоский лист «График отпусков» (14 колонок) и лист «Сводка»; `Content-Disposition: attachment; filename="vacation-schedule-{year}.xlsx"`;
  - `template=t-7` (issue #110, ожидается на бэкенде) — печатная форма «Унифицированная форма № Т-7» в `.xlsx`: лист «График отпусков» с графами `табельный номер`, `фамилия И.О.`, `структурное подразделение`, `должность (специальность, профессия)`, объединённая графа «Отпуск» с подколонками `с`, `по`, `дней` и `примечание`; контрольная группа, роль, вид отпуска, статус, списываемые и праздничные дни в Т-7 не выгружаются. Ожидаемый `Content-Disposition: attachment; filename="vacation-schedule-t7-{year}.xlsx"`; если заголовок не пришёл, фронтенд использует это же имя по умолчанию;
  - `200`: `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`; фронтенд читает имя файла из `Content-Disposition`;
  - `404` при несуществующей контрольной группе, `422` при невалидных параметрах (включая неизвестный `template`, если бэкенд его валидирует; предпочтительно трактовать неизвестный `template` как `1c-zup-3.1`).
- Для журнала выгрузок: `GET /api/v1/reports/export-journal` возвращает `template` как человекочитаемую подпись шаблона (`1С: ЗУП 3.1` / `Унифицированная форма № Т-7`); фронтенд нормализует и код, и подпись. В `download_url` для шаблона Т-7 необходимо включать `template=t-7`, иначе повторное скачивание записи из журнала сформирует файл шаблона 1С.
- Для построения предпросмотра на клиенте используются:
  - `GET /api/v1/employees?status=all&limit=200&offset=...` — нужны и активные, и архивные сотрудники (выгрузка включает архивных);
  - `GET /api/v1/vacation-requests?date_from=YYYY-01-01&date_to=YYYY-12-31&limit=200&offset=...` — нужны заявки всех статусов, пересекающиеся с годом;
  - `GET /api/v1/control-groups?status=all&limit=200&offset=...`;
  - `GET /api/v1/control-groups/{group_id}?include_archived=true` — для фильтра по контрольной группе (включая архивных участников).

Требования и ограничения:
- фильтр `status` в `GET /vacation-requests` сейчас не поддерживает массив статусов; фронтенд запрашивает все статусы и фильтрует локально — при росте данных желательно добавить повторяемый `status`;
- порядок строк предпросмотра повторяет правила выгрузки: подразделение (пустые в конце), фамилия, имя, отчество, `employee_id`, дата начала, `request_id`;
- в интерфейсе доступны два шаблона выгрузки: «1С: ЗУП 3.1» (`1c-zup-3.1`, по умолчанию) и «Унифицированная форма № Т-7» (`t-7`); отдельного API списка шаблонов нет;
- предпросмотр на `/admin/reports/export/preview` всегда показывает таблицу формы Т-7 независимо от выбранного шаблона; шаблон определяет формат скачиваемого `.xlsx`-файла и отображается в параметрах предпросмотра и журнале выгрузок;
- журнал выгрузок серверный: `GET /api/v1/reports/export-journal`; запись создаётся сервером при успешной генерации `.xlsx`.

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

**Статус:** фронтенд подключён к реальным эндпоинтам (issue #118).

Используемые запросы:
- `GET /api/v1/employees/import/template` — скачивание шаблона `.xlsx` (`Blob` + имя из `Content-Disposition`);
- `POST /api/v1/employees/import/preview` — `multipart/form-data` с полем `file`, `200` с `EmployeeImportPreviewResponse` (`import_id`, `status: "preview"`, `total_rows`, `new_rows`, `existing_rows`, `error_rows`, `mode_stats` по режимам `add | update | merge` со счётчиками `create/update/unchanged/skip_by_mode/error`, `ignored_columns`, `new_departments`, `new_positions`, `errors[]` с реальным номером строки файла, ФИО, табельным и проблемой, `errors_truncated`, `created_at`, `expires_at`); `413` — файл > 5 МБ, `422` — неверный формат/структура/пустой файл/> 10 000 строк;
- `POST /api/v1/employees/import/confirm` — JSON `{ import_id, mode }`, `200` с `EmployeeImportConfirmResponse` (`created`, `updated`, `unchanged`, `skipped_by_mode`, `error_rows`, `created_departments`, `created_positions`, `protocol_url`); `404` — сессия не найдена, `409` — сессия истекла, уже завершена или ни одна строка не применена (тело `{ detail, import_id }`, протокол остаётся доступен);
- `GET /api/v1/employees/import/{id}/protocol` — CSV-протокол всех строк сессии (`409` для незавершённого предпросмотра);
- `GET /api/v1/employees/import/{id}` — карточка сессии для перехода по ссылке из уведомлений (`/admin/employees/import?import_id={id}`).

Поведение интерфейса:
- предпросмотр → выбор режима без повторной загрузки: плитки и итог пересчитываются из `mode_stats`;
- подтверждение показывает результат (`created/updated/unchanged/skipped_by_mode/error_rows`, созданные подразделения и должности) и позволяет скачать протокол;
- клиент валидирует расширение (`.xlsx` / `.csv`) и размер до 5 МБ; ошибки `413/422/403/404/409` выводятся тостом и inline-сообщением.
