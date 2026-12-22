# Трёхтабличный протокол аудита и серверный журнал выгрузок Excel (без `POST` и хранения файлов)

Для сценариев истории/аудита (R7) и журнала выгрузок Excel для 1С (R6) из issue #90 требуется достоверный неизменяемый след операций с учётом `responsibility_scope`. Мы решили добавить таблицы `vacation_request_events` и `control_group_events` в пару к существующей `planning_campaign_events`, отдавать общий read-only `GET /api/v1/audit/protocol` через `UNION ALL` (закрытый `403` для `employee` и без `draft`-событий для `manager`), а записи в `export_journal` создавать исключительно на сервере внутри `GET /api/v1/reports/vacation-schedule.xlsx`, храня только метаданные без `.xlsx`-файлов и без открытого клиентского `POST /api/v1/reports/export-journal`.

## Considered Options

- **Открытый клиентский `POST /api/v1/reports/export-journal` vs запись строго на сервере при генерации `.xlsx`**: отдельный `POST` с клиента позволяет потерять запись при сбое сети или подделать `user_id`, фильтры и `file_size`. Внутренняя запись после успешного построения Excel гарантирует целостность журнала без лишнего запроса с фронта.
- **Хранение бинарных `.xlsx`-файлов на диске/в БД/S3 vs метаданные + повторная генерация по `download_url`**: сохранение каждого выгруженного файла требует управления хранилищем, сроками очистки и правами доступа к старым снапшотам. Метаданные со ссылкой на повторный `GET /api/v1/reports/vacation-schedule.xlsx?...` достаточны для R6; при необходимости архивных снапшотов хранилище можно добавить позже.
- **Одна полиморфная таблица `audit_events` vs отдельные таблицы `vacation_request_events`, `control_group_events`, `planning_campaign_events`**: таблица `planning_campaign_events` уже существует с `FK` и строгими `event_type`; отдельные таблицы для заявок и контрольных групп сохраняют ссылочную целостность (`ON DELETE CASCADE`) и единый шаблон, а `UNION ALL` с детерминированным `ORDER BY created_at DESC, scope ASC, id DESC` объединяет их в `/api/v1/audit/protocol`.

## Consequences

- `vacation_request_events` помечает события черновой фазы флагом `is_draft_event`, чтобы надёжно скрывать их от `manager` как в `GET /api/v1/vacation-requests/{id}/history`, так и в `GET /api/v1/audit/protocol`.
- В `web/` удаляются `POST /api/v1/reports/export-journal` и `localStorage`-fallback в `useExportJournal.ts`.
- `GET /api/v1/audit/protocol` возвращает JSON с `schema_version: "1.0"` и фильтруется по `responsibility_scope` руководителя (кампании доступны всем `manager`/`admin`).
