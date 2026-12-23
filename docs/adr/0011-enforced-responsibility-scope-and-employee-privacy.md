# Принудительная фильтрация по области ответственности (`responsibility_scope`) и приватность сотрудников

В [ADR 0006](./0006-accounts-rbac-and-jwt-auth.md) доступ `manager` был временно оставлен глобальным, а поле `responsibility_scope` в `accounts` использовалось справочно. Для закрытия сценариев руководителя (R1–R7) и сотрудника (C3, C5) из issues #90 и #99 мы решили включить серверное принудительное применение уже существующего `accounts.responsibility_scope` (`all | department | groups`, `scope_department_id`, `account_scope_groups`) без добавления `manager_id` на `employees`/`control_groups`, с рекурсивным обходом дерева подразделений (`UNION`), read-only контекстом кросс-отдельных групп на Ганте и усечённой проекцией профилей коллег для `employee`.

## Considered Options

- **Глобальная видимость `manager` (прежний [ADR 0006](./0006-accounts-rbac-and-jwt-auth.md)) vs принудительный скоупинг по `accounts.responsibility_scope`**: справочное хранение scope не изолирует данные подразделений и контрольных групп между руководителями. Единый сервисный модуль скоупинга (с `selectinload(Account.scope_groups)` в `get_current_account`) применяет ограничения во всех роутерах чтения и записи.
- **Добавление `manager_id` в `employees`/`control_groups` vs динамический вывод ответственных из `accounts`**: колонки `responsibility_scope`, `scope_department_id` и `account_scope_groups` с CHECK-ограничениями уже есть в БД; дублировать ту же связь через `manager_id` ([ADR 0005](./0005-excel-1c-export-and-employee-hr-fields.md)) создаёт риск рассинхронизации. Ответственные руководители для диалога отправки C3 и маршрутизации уведомлений вычисляются по приоритету `groups → department → all` с фоллбэком на активных `admin`, если подходящего `manager` нет.
- **Полное скрытие чужих сотрудников в кросс-отдельной группе (`scope = department`) vs read-only контекст на Ганте**: полное скрытие сотрудников другого подразделения ломает расчёт и визуализацию реальных **Коллизий взаимозаменяемости** в группе. В Ганте и коллизиях они отображаются как read-only контекст (ФИО, роль, полосы `pending | approved` без HR-полей и перехода к заявке), тогда как `/employees`, `/vacation-requests`, `audit/protocol`, выгрузка Excel 1С и мутации строго ограничены деревом `scope_department_id`.
- **Полная карточка коллег в `GET /api/v1/employees` vs усечённая проекция для `employee`**: `employee` нужны только ФИО, подразделение, должность и активность коллег из своих групп; `email`, `tab_number` и `annual_vacation_days` скрываются.

## Consequences

- `manager` с `scope = groups` и пустым `scope_group_ids` получает пустые списки (в UI — сообщение «Обратитесь к администратору»), а прямое обращение к чужому ID возвращает `403`.
- Рекурсивный CTE по `departments.parent_id` при чтении использует `UNION` (не `UNION ALL`) как дополнительную страховку от зацикливания поверх существующей проверки записи в `validate_department_parent`.
- Для `employee` на `GET /api/v1/control-groups/{id}/gantt` чужая группа даёт `403`, на своей возвращаются собственные периоды во всех статусах и периоды коллег только в `pending | approved` без `collisions` и чужих `compliance`-диагностик.
- Термин **Область ответственности** в [GLOSSARY.md](../../GLOSSARY.md) обновлён с «справочно» на реальное ограничение доступа.
