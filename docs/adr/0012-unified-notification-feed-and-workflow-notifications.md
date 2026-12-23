# Единая лента уведомлений (`/notifications/feed`) и отдельная таблица `workflow_notifications`

Существующая таблица `collision_notifications` жёстко привязана `NOT NULL`-ключами к `(recipient_employee_id, control_group_id, role_id)` и управляется транзакционным циклом `active → resolved` ([ADR 0004](./0004-collision-analysis-gantt-and-notification-lifecycle.md), [ADR 0007](./0007-planning-campaigns-lifecycle-and-rules.md)). Для уведомлений всех ролей (#89, #90, #99) мы решили сохранить `collision_notifications` без изменений, ввести отдельную таблицу `workflow_notifications` (с адресацией по `recipient_account_id`), агрегировать обе таблицы через детерминированный `UNION ALL` в `GET /api/v1/notifications/feed` со строковым составным ID (`"col:{id}"` / `"wf:{id}"`), а напоминания `deadline_approaching` материализовать лениво с дедупликацией вместо запуска фонового планировщика.

## Considered Options

- **Расширение `collision_notifications` nullable-полями vs отдельная таблица `workflow_notifications`**: перегрузка `collision_notifications` ослабляет `NOT NULL`-инварианты и смешивает два разных жизненных цикла (актуальность коллизии vs неизменяемое событийное оповещение). Две таблицы сохраняют строгие ограничения схемы и старые эндпоинты `/api/v1/notifications*`.
- **Числовой `id` в `/notifications/feed` и переиспользование `/notifications/{id}/read` vs составной строковый `id` (`col:` / `wf:`) и `/notifications/feed/{feed_id}/read`**: при двух таблицах числовые автоинкрементные `id` неизбежно совпадут. Строковый идентификатор с префиксом (плюс явные поля `source` и `entity_id`) устраняет коллизии в едином эндпоинте чтения и отметки прочитанным.
- **Чтение/отметка по `recipient_account_id` из query/body vs строго из JWT**: доверие параметру от клиента открывает чтение и изменение чужих уведомлений; получатель всегда извлекается из текущего токена.
- **Фоновый cron/Celery для `deadline_approaching` vs ленивая материализация на `GET /notifications/feed`**: ради одного напоминания за 3 дня до дедлайна вводить отдельного воркера и брокер избыточно. Ленивая вставка через `INSERT ... ON CONFLICT (recipient_account_id, dedup_key) WHERE dedup_key IS NOT NULL DO NOTHING` с таргетингом только на аккаунты с открытыми действиями даёт ровно одно уведомление на этап без дополнительной инфраструктуры.

## Consequences

- В [GLOSSARY.md](../../GLOSSARY.md) добавлен термин **Событийное уведомление**, разграниченный с **Уведомлением о коллизии**.
- События заявок, сообщений, кампаний и коллизий пишутся синхронно в транзакциях доменных операций; при отсутствии активного `manager` в `responsibility_scope` оповещения уходят активным `admin`.
- Пагинация `GET /api/v1/notifications/feed` опирается на детерминированную сортировку `ORDER BY created_at DESC, source ASC, entity_id DESC`.
- Старые эндпоинты `POST /api/v1/notifications/{id}/read` и `read-all` остаются работать исключительно с `collision_notifications`.
