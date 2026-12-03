# Спецификация бэкенд-модуля «Производственный календарь»

Документ фиксирует согласованную архитектуру, схему БД PostgreSQL, правила импорта XML (`xmlcalendar.ru`), валидацию и REST API контракт (OpenAPI) модуля производственного календаря.

Связанные документы:
- [GLOSSARY.md](../../GLOSSARY.md) — словарь доменных терминов;
- [0001-production-calendar-model.md](../adr/0001-production-calendar-model.md) — ADR по модели хранения и разделению типов дней.

---

## 1. Общие границы и зависимости

- **Область действия:** единый общекорпоративный производственный календарь РФ (без разделения по странам и регионам в таблицах и маршрутах).
- **Офлайн-режим:** никаких исходящих HTTP-запросов; данные попадают в систему только через загрузку XML-файла администратором или через ручной CRUD.
- **Новая зависимость (`backend/pyproject.toml`):** `defusedxml` (и при необходимости `types-defusedxml` или обёртка со строгой типизацией под `mypy --strict`) для защиты от XXE, DTD и XML-бомб (Billion Laughs).

---

## 2. Схема базы данных (PostgreSQL + SQLAlchemy 2.0)

Все перечисления хранятся как `VARCHAR` с `CHECK`-ограничениями (`SQLAlchemy Enum(..., native_enum=False)`). Все временные метки — `TIMESTAMPTZ` в UTC.

### 2.1. Таблица `calendar_years` (метаданные ревизий по годам)

Хранит одну актуальную строку на каждый импортированный год.

| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `year` | `SMALLINT` | `PRIMARY KEY`, `CHECK (year BETWEEN 1900 AND 2100)` | Календарный год (`<calendar year="...">`) |
| `xml_date` | `DATE` | `NULL` | Дата редакции из атрибута `date` (например, `2026-09-30`) |
| `lang` | `VARCHAR(10)` | `NULL` | Атрибут `lang` из XML (например, `ru`) |
| `country` | `VARCHAR(10)` | `NULL` | Атрибут `country` из XML (`ru`) |
| `imported_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Момент последнего успешного импорта XML за год |

### 2.2. Таблица `holidays` (единый справочник праздников)

Глобальный справочник праздников, переиспользуемый между годами и в ручном CRUD.

| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `id` | `INTEGER` | `PRIMARY KEY GENERATED ALWAYS AS IDENTITY` | Суррогатный первичный ключ |
| `title` | `VARCHAR(255)` | `NOT NULL`, `CHECK (btrim(title) <> '')` | Название праздника (нормализуется через `.strip()`) |

**Индексы:**
- `uq_holidays_lower_title`: `UNIQUE INDEX ON holidays (LOWER(title))` — регистронезависимая уникальность названий.

### 2.3. Таблица `calendar_days` (разреженные дни-исключения)

Хранит только отклонения от базовой пятидневной недели (Пн–Пт рабочие, Сб–Вс выходные). Жёсткий `FOREIGN KEY` на `calendar_years(year)` намеренно **не ставится**, чтобы администратор мог вносить ручные правки на год до загрузки XML.

| Колонка | Тип PostgreSQL | Ограничения | Описание |
| --- | --- | --- | --- |
| `day_date` | `DATE` | `PRIMARY KEY` | Конкретная календарная дата (`YYYY-MM-DD`) |
| `day_type` | `VARCHAR(20)` | `NOT NULL`, `CHECK (day_type IN ('holiday', 'day_off', 'shortened', 'working_day'))` | Тип дня-исключения |
| `holiday_id` | `INTEGER` | `NULL`, `REFERENCES holidays(id) ON DELETE RESTRICT` | Ссылка на праздник (только при `day_type = 'holiday'`) |
| `transferred_from` | `DATE` | `NULL`, `CHECK (transferred_from IS NULL OR transferred_from <> day_date)` | Исходная дата переноса (из атрибута `f` в XML или вручную) |
| `source` | `VARCHAR(20)` | `NOT NULL`, `CHECK (source IN ('xml_import', 'manual'))` | Происхождение записи |
| `note` | `VARCHAR(255)` | `NULL` | Опциональный комментарий администратора |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время создания записи |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL`, `DEFAULT now()` | Время последнего обновления записи |

**Табличные ограничения (`CHECK`) и индексы:**
- `ck_calendar_days_holiday_consistency`:
  ```sql
  (day_type = 'holiday' AND holiday_id IS NOT NULL)
  OR (day_type <> 'holiday' AND holiday_id IS NULL)
  ```
- `ix_calendar_days_holiday_id`: `INDEX ON calendar_days (holiday_id)` — ускорение JOIN со справочником и проверки перед удалением праздника.

---

## 3. Парсинг, валидация и синхронизация XML

### 3.1. Приём и безопасность файла
- Формат запроса: `multipart/form-data` (`file: UploadFile`).
- Максимальный размер файла: **1 МБ** (`1_048_576` байт). При превышении — `413 Content Too Large`.
- Парсинг выполняется через `defusedxml.ElementTree.fromstring` (блокировка внешних сущностей, DTD и entity expansion). При синтаксической ошибке XML или срабатывании `DefusedXmlException` — `422 Unprocessable Entity`.

### 3.2. Валидация структуры и содержимого (атомарный проход)
Парсер не останавливается на первой ошибке: все нарушения структуры и календарных правил собираются за один проход и возвращаются в `422 Unprocessable Entity` в стандартном формате FastAPI (`{"detail": [{"loc": [...], "msg": "...", "type": "..."}]}`).

Проверяемые правила:
1. Корневой тег — `<calendar>`:
   - атрибут `year` обязателен, целое число в диапазоне `1900..2100`;
   - если передан query/form-параметр `expected_year`, он должен совпадать с `year`;
   - если присутствует атрибут `country`, его значение должно быть `"ru"` (без учёта регистра или строго `"ru"` — нормализуем `lower() == "ru"`);
   - если присутствует атрибут `date`, он должен парситься в дату формата `YYYY.MM.DD` (или `YYYY-MM-DD`).
2. Секция `<holidays>` (если присутствует):
   - каждый `<holiday>` имеет непустые `id` и `title` (обрезается `strip()`);
   - `id` уникальны в рамках файла;
   - `title` уникальны в рамках файла (без учёта регистра).
3. Секция `<days>`:
   - каждый `<day>` содержит валидный `d="MM.DD"` — дата обязана существовать в указанном `year` (например, `02.30` или `02.29` в невисокосном году отклоняются);
   - даты `d` не дублируются в файле;
   - атрибут `t` обязателен и принадлежит `{"1", "2", "3"}`;
   - если указан `h`: должен ссылаться на существующий `id` из `<holidays>` этого же файла и допускается только при `t="1"`;
   - если указан `f`: должен быть валидной датой `MM.DD` в указанном `year` и не совпадать с `d`;
   - маппинг в `day_type`:
     - `t="1"` и задан `h` → `holiday` (`holiday_id` из справочника);
     - `t="1"` и нет `h` → `day_off`;
     - `t="2"` → `shortened`;
     - `t="3"` → `working_day`.

### 3.3. Транзакционная синхронизация при импорте
Все операции выполняются в единой транзакции БД:
1. Upsert строки в `calendar_years` по `year` (`xml_date`, `lang`, `country`, `imported_at = now()`).
2. Upsert праздников из `<holidays>` в `holidays` (по `LOWER(title)`).
3. **Режим `overwrite_manual = false` (по умолчанию):**
   - удаляются записи `calendar_days` в диапазоне `[year-01-01, year-12-31]` с `source = 'xml_import'`, даты которых отсутствуют в новом XML (считаем `deleted`);
   - для дат из нового XML: отсутствующие вставляются (`created`, `source = 'xml_import'`), существующие с `source = 'xml_import'` обновляются (`updated`), существующие с `source = 'manual'` не изменяются (попадают в `skipped_manual` и `skipped_manual_dates`).
4. **Режим `overwrite_manual = true`:**
   - удаляются все записи `calendar_days` в диапазоне `[year-01-01, year-12-31]`, отсутствующие в новом XML (включая `manual`);
   - для всех дат из нового XML выполняется upsert с перезаписью `source = 'xml_import'` (включая ранее бывшие `manual`).

---

## 4. Бизнес-правила ручного CRUD

- **Проверка базовой пятидневки (`422` при нарушении):**
  - `day_type = "day_off"` запрещён для субботы и воскресенья (они выходные по умолчанию);
  - `day_type = "working_day"` запрещён для понедельника–пятницы (они рабочие по умолчанию);
  - `day_type = "holiday"` и `day_type = "shortened"` допустимы в любой день недели.
- **Согласованность `holiday_id` (`422` при нарушении):**
  - для `day_type = "holiday"` `holiday_id` обязателен и должен существовать в `holidays`;
  - для остальных типов `holiday_id` должен быть `null`;
  - при `PATCH` с изменением `day_type` с `holiday` на другой тип `holiday_id` автоматически сбрасывается в `null`, если в теле запроса не передан ненулевой `holiday_id` (если передан ненулевой — `422`).
- **Перенос:** `transferred_from` не может совпадать с `day_date` (`422`).
- **Источник записи:** `POST /days` и `PATCH /days/{day_date}` всегда устанавливают `source = "manual"`.
- **Удаление дня:** `DELETE /days/{day_date}` выполняет физическое удаление строки (hard delete); дата возвращается к базовому правилу пятидневки.
- **Удаление праздника:** `DELETE /holidays/{holiday_id}` возвращает `409 Conflict`, если на праздник ссылается хотя бы один день в `calendar_days`.
- **Сброс года:** `DELETE /years/{year}` удаляет строку из `calendar_years` (если она есть) и все `calendar_days` в диапазоне `[year-01-01, year-12-31]`. Если за год нет ни метаданных, ни дней — возвращает `404 Not Found`.

---

## 5. REST API и OpenAPI-контракт

Базовый префикс: `/api/v1/calendar`, тег OpenAPI: `calendar`.

### 5.1. Сводная таблица эндпоинтов

| Метод и путь | Назначение | Параметры / Тело | Коды ответов |
| --- | --- | --- | --- |
| `POST /api/v1/calendar/import` | Импорт XML-файла за год | Query/Form: `overwrite_manual: bool = false`, `expected_year: int \| None`; Multipart: `file` | `200`, `413`, `422` |
| `GET /api/v1/calendar` | Чтение календаря за год или диапазон | Query: `year: int` **или** (`date_from: date` + `date_to: date`); опц. `day_type`, `source` | `200`, `422` |
| `GET /api/v1/calendar/days/{day_date}` | Получить один день-исключение | Path: `day_date: date` (`YYYY-MM-DD`) | `200`, `404`, `422` |
| `POST /api/v1/calendar/days` | Создать день-исключение вручную | Body: `CalendarDayCreate` | `201`, `409`, `422` |
| `PATCH /api/v1/calendar/days/{day_date}` | Частично обновить день-исключение | Path: `day_date: date`; Body: `CalendarDayUpdate` | `200`, `404`, `422` |
| `DELETE /api/v1/calendar/days/{day_date}` | Удалить день-исключение | Path: `day_date: date` | `204`, `404`, `422` |
| `DELETE /api/v1/calendar/years/{year}` | Полностью очистить год (дни + метаданные) | Path: `year: int` (`1900..2100`) | `204`, `404`, `422` |
| `GET /api/v1/calendar/holidays` | Список всех праздников справочника | — (отсортировано по `title`) | `200` |
| `POST /api/v1/calendar/holidays` | Создать праздник в справочнике | Body: `HolidayCreate` | `201`, `409`, `422` |
| `PATCH /api/v1/calendar/holidays/{holiday_id}` | Переименовать праздник | Path: `holiday_id: int`; Body: `HolidayUpdate` | `200`, `404`, `409`, `422` |
| `DELETE /api/v1/calendar/holidays/{holiday_id}` | Удалить неиспользуемый праздник | Path: `holiday_id: int` | `204`, `404`, `409`, `422` |

### 5.2. Pydantic-схемы контракта

```text
DayType = Literal["holiday", "day_off", "shortened", "working_day"]
DaySource = Literal["xml_import", "manual"]

HolidayCreate / HolidayUpdate:
  title: str (min_length=1, max_length=255, stripped)

HolidayResponse:
  id: int
  title: str

CalendarYearMetaResponse:
  year: int
  xml_date: date | None
  lang: str | None
  country: str | None
  imported_at: datetime

CalendarDayResponse:
  day_date: date
  day_type: DayType
  holiday: HolidayResponse | None
  transferred_from: date | None
  source: DaySource
  note: str | None
  created_at: datetime
  updated_at: datetime

CalendarResponse (GET /api/v1/calendar):
  years: list[CalendarYearMetaResponse]
  days: list[CalendarDayResponse]

CalendarDayCreate (POST /api/v1/calendar/days):
  day_date: date
  day_type: DayType
  holiday_id: int | None = None
  transferred_from: date | None = None
  note: str | None = None (max_length=255)

CalendarDayUpdate (PATCH /api/v1/calendar/days/{day_date}):
  day_type: DayType | None = None
  holiday_id: int | None = None
  transferred_from: date | None = None
  note: str | None = None (max_length=255)

CalendarImportResponse (POST /api/v1/calendar/import):
  year: int
  xml_date: date | None
  imported_at: datetime
  overwrite_manual: bool
  created: int
  updated: int
  deleted: int
  skipped_manual: int
  skipped_manual_dates: list[date]
```

### 5.3. Ключевые правила валидации параметров `GET /api/v1/calendar`
- Должен быть передан либо `year`, либо оба параметра `date_from` и `date_to` (смешение или неполная пара → `422`).
- Для диапазона обязательно `date_from <= date_to` (иначе → `422`).
- Возвращает `200 OK` даже если за указанный год/диапазон данных нет (`years: []`, `days: []`).
- В `years` возвращаются метаданные из `calendar_years` для всех годов, пересекающихся с запрошенным `year` или отрезком `[date_from, date_to]`.
