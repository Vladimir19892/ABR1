# ABR1 — Phase 2 Finance Architecture

**Дата:** 05.12.2026  
**Статус:** Локальная реализация по утверждённому финальному дизайну

---

## 1. Утверждённые бизнес-правила

1. **Политика Aidat:**
   - Значением по умолчанию служит `system_metadata.default_aidat` (текущее значение `2400 TRY`, управляется `MANAGER` в `/api/v1/admin/settings`).
   - `MANAGER` и `ACCOUNTANT` могут переопределять сумму при индивидуальном или массовом начислении.
   - Отдельные индивидуальные регулярные тарифы на квартиру в Phase 2 не вводятся.
2. **Напоминания о долге:**
   - `POST /api/v1/finances/debts/:apartmentId/remind` только проверяет наличие долга и фиксирует событие `finance.debt_reminder.recorded` в `audit_log`.
   - Фактическая доставка уведомлений жильцам в Phase 2 не выполняется (перенесена в Phase 3), интерфейс явно сообщает об audit-only фиксации.
3. **Неизменяемость истории:**
   - Финансовые записи нельзя удалять или редактировать задним числом (`DELETE` запрещён триггерами SQLite).
   - Корректировки (`void` начисления, `reverse` платежа/расхода) разрешены только роли `MANAGER` с обязательной причиной (`reason`) и записью в `audit_log`.
4. **Безопасный переход данных:**
   - Демонстрационные данные `localStorage` / `seedData.ts` не удаляются и автоматически не переносятся в D1. При авторизации через API все финансовые экраны работают исключительно с данными D1.

---

## 2. Матрица прав доступа (RBAC)

| Действие / Ресурс | `MANAGER` | `ACCOUNTANT` | `RESIDENT` (`can_view_finances=1`) | `RESIDENT` (`can_view_finances=0`) / `MAINTENANCE_STAFF` |
|---|---|---|---|---|
| Сводка, реестр, отчёты, должники, расходы комплекса | Да | Да | `403 FORBIDDEN` | `403 FORBIDDEN` |
| Карточка финансов квартиры и детали операции по квартире | Все 40 кв. | Все 40 кв. | Только свои кв. с `can_view_finances=1` | `403 FINANCE_ACCESS_DENIED` |
| Платёжные реквизиты (`payment-instructions`) | Да | Да | Только при `can_view_finances=1` на кв. | `403 FINANCE_ACCESS_DENIED` |
| Регистрация платежа, начисления (`single`/`bulk`), расхода, фиксация напоминания | Да | Да | `403 FORBIDDEN` | `403 FORBIDDEN` |
| `void` начисления / `reverse` платежа или расхода | **Да** | `403 FORBIDDEN` | `403 FORBIDDEN` | `403 FORBIDDEN` |
| Изменение `default_aidat` (`/api/v1/admin/settings`) | **Да** | `403 FORBIDDEN` | `403 FORBIDDEN` | `403 FORBIDDEN` |

Все небезопасные HTTP-методы защищены проверкой сессии (`requireAuth`), CSRF-токена и `Origin`.

---

## 3. Схема Cloudflare D1 (`migrations/0007_finance_ledger.sql`)

- **`apartment_finance_state`**: `(apartment_id PK -> apartments, version INTEGER NOT NULL >= 0, updated_at)`. Инициализируется при миграции для всех существующих квартир и автоматически создаётся триггером `trg_apartments_init_finance_state AFTER INSERT ON apartments`.
- **`finance_idempotency`**: `(id, actor_person_id, operation_type, idempotency_key, request_hash, target_kind, target_id, response_status, response_json, created_at)` с `UNIQUE(actor_person_id, operation_type, idempotency_key)`.
- **`charges`**: начисления (`monthly_aidat`, `additional`, `adjustment`), внешний ключ на `apartment_finance_state(apartment_id)`, жизненный статус `status IN ('active', 'voided')`, частичный индекс `UNIQUE(apartment_id, period_key) WHERE charge_kind = 'monthly_aidat' AND status = 'active'`.
- **`payments`**: входящие платежи от квартир (`bank_transfer`, `cash`, `card`, `other`), внешний ключ на `apartment_finance_state(apartment_id)`, жизненный статус `status IN ('posted', 'reversed')`, уникальный `receipt_code`.
- **`payment_allocations`**: **канонический источник истины** распределения платежей по начислениям (`status IN ('active', 'reversed')`). Мутируемые агрегатные колонки на `charges` и `payments` отсутствуют; оплаченные суммы, остатки и авансы вычисляются из активных аллокаций.
- **`expense_categories`** & **`expenses`**: справочник категорий и расходы комплекса (не влияют на баланс квартир).
- **SQLite-триггеры**:
  - проверка существования квартиры и строки `apartment_finance_state` на `BEFORE INSERT`;
  - проверка инвариантов FIFO/сумм и активных статусов при вставке в `payment_allocations` (`RAISE(ABORT, ...)`);
  - запрет изменения финансовых полей и запрет `DELETE` для `charges`, `payments`, `payment_allocations`, `expenses`.

---

## 4. Атомарность D1, FIFO-конвейер и идемпотентность

### 4.1. Атомарный 8-шаговый конвейер мутаций
Внутри `env.DB.batch([...])` не выполняются динамические JS-чтения или условные ветвления:
1. Выполнить **один read-only `env.DB.batch([...])`** для получения согласованного snapshot квартиры/группы квартир (`charges`, `payments`, активные `payment_allocations`) и версий `apartment_finance_state`.
2. В TypeScript детерминированно рассчитать целевое FIFO-распределение (начисления `due_date ASC, period_key ASC, created_at ASC, id ASC`; платежи `payment_date ASC, created_at ASC, id ASC`) и дельту `payment_allocations` (`reversed` + новые `active`).
3. Сформировать единый неизменяемый write `env.DB.batch([...])`:
   - version guard и инкремент `version = version + 1` для **каждой** затронутой квартиры (`SET version = CASE WHEN version = ? THEN version + 1 ELSE NULL END`);
   - вставка/обновление финансовых сущностей;
   - закрытие смещённых и вставка новых `payment_allocations`;
   - запись в `finance_idempotency`;
   - запись в `audit_log` через `prepareAuditLogStatement` из `worker/services/audit.ts` с проверкой в `NOT NULL` колонке `target_id` наличия обновлённых `apartment_finance_state` версий (`COUNT(*) = expectedCount`).
4. Если хотя бы одна версия изменилась конкурентно, отсутствует `apartment_finance_state`, сработал триггер или упала вставка `audit_log` — **вся транзакция D1 откатывается целиком**, возвращается `409 FINANCE_CONFLICT`.
5. Массовое начисление (`/charges/bulk`) выполняется strictly **all-or-nothing** с проверкой версий всех квартир выбранного скоупа (`all` / `A` / `B`) и защитой от дублей `monthly_aidat` за период (`409 DUPLICATE_PERIOD_CHARGE`).

### 4.2. Идемпотентность `POST`-операций
- До обращения к `finance_idempotency` выполняются `requireAuth` + CSRF/Origin + RBAC.
- В SHA-256 `request_hash` включаются: `actor_person_id`, `operation_type`, нормализованное тело запроса, path parameters и целевой ID ресурса.
- Повтор с тем же ключом, владельцем и `request_hash` (включая повтор после сетевого timeout) возвращает исходные `response_status` и `response_json` без повторной проводки и без дубля в `audit_log`.
- Повтор с тем же ключом и другим `request_hash` возвращает `409 IDEMPOTENCY_KEY_CONFLICT`.
- При конкурентной гонке по `UNIQUE(actor_person_id, operation_type, idempotency_key)` второй `batch()` откатывается, а сервер перечитывает сохранённый результат первой операции.

---

## 5. Денежная точность и мультивалютность (`TRY`, `USD`, `EUR`, `GBP`)

- Базовая валюта балансов, отчётности и FIFO — `TRY` (`INTEGER` kuruş, `1 TRY = 100 kuruş`).
- Поддерживаемые валюты операций: `TRY`, `USD`, `EUR`, `GBP` (миграция `migrations/0008_finance_usd_support.sql` аддитивно обновляет SQL `CHECK`-ограничения таблиц `charges`, `payments`, `expenses` с сохранением всех данных, ключей, индексов, триггеров и связей `payment_allocations`).
- Начальные курсы по умолчанию в финансовых формах (доступны для ручного редактирования `MANAGER` и `ACCOUNTANT` до отправки, без автозагрузки и внешних FX API):
  - `1 USD = 50.95 TRY`
  - `1 EUR = 55.17 TRY`
  - `1 GBP = 66.19 TRY`
  - `1 TRY = 1 TRY`
- Для операций в `USD`/`EUR`/`GBP` сохраняются `original_currency`, `original_amount_minor` (`INTEGER`), фактический `exchange_rate_micros` (`10^-6`) и `amount_try_kurus`.
- Пересчёт в `TRY kuruş` выполняется через `BigInt`:
  `tryKurus = (BigInt(originalAmountMinor) * BigInt(exchangeRateMicros) + 500_000n) / 1_000_000n`
  с проверкой границ и `Number.isSafeInteger(...)` до привязки параметров в D1.
- Исторические курсы зафиксированы неизменяемыми; авансы сохраняются в `TRY kuruş` момента оплаты без задней курсовой переоценки.
