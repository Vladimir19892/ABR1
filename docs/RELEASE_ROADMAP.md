# ABR1 Resident & Management — Release Roadmap

**Стратегия:** `RELEASE FIRST — NO REPETITIVE AUDITS`  
**Актуализировано:** 05.12.2026  

## 1. Принципы разработки

1. Проект движется к Release Candidate по утверждённым фазам без повторных формальных аудитов уже закрытых этапов.
2. **Production** строго исключён до отдельного финального релиза.
3. Изменения в окружении без `.git` отслеживаются через неперезаписываемые резервные копии в `/tmp/` и пофайловые `diff`-сравнения.
4. Все проверки в Staging выполняются строго по одному тесту за шаг после явного разрешения владельца проекта.

---

## 2. Статус фаз проекта

### Завершённые этапы (по отчётам владельца проекта)
- **Phase 1A — Real Admin UI Integration:** управление пользователями/сотрудниками, статусами, привязками квартир, доступом к финансам, сессиями, защитой последнего активного `MANAGER`, RBAC/CSRF/Origin, 6 языков. *(Отчёт: 9/9 PASS).*
- **Phase 1B — Settings & Apartments D1 Integration:** настройки комплекса и базовая ставка `default_aidat` в D1 (`system_metadata`), реестр 40 квартир и жильцов через `person_apartments`, аудит настроек, 6 языков. *(Отчёт: 8/8 PASS + 9/9 Phase 1A regression + `verify:i18n` PASS + `cf:check:staging` PASS).*
- **Staging Release (Phase 1B):**
  - Worker: `abr1-portal-staging` (`https://abr1-portal-staging.bobgameak.workers.dev`)
  - D1: `abr1-staging`
  - R2: `abr1-attachments-staging`
  - Deployment ID: `fedddc52-59ae-4b04-a19f-249d04a1ed4c`
  - Примечание по тесту №8: в отчёте по локальному скрипту `verify:staging-accounts` зафиксирован `FAIL` из-за ожидания `404 ENDPOINT_DISABLED` вместо `404 API_ROUTE_NOT_FOUND` (тесты 1–7 и 9–19 — `PASS`).

### Активная фаза
- **Phase 2 — Finance Ledger & Portal Integration:**
  - Локальная реализация (D1-схемы `0007` и `0008`, атомарный ledger, канонический FIFO, `TRY`/`USD`/`EUR`/`GBP` через `BigInt`, идемпотентность, RBAC, UI-интеграция и 6 языков).
  - Далее: пошаговая локальная верификация → Staging D1 backup + миграции `0007`/`0008` → Staging deploy + пошаговая верификация.

### Последующие фазы
- **Phase 3 — Documents, Announcements & Real Notifications:** хранение документов и объявлений в D1/R2, доставка уведомлений жильцам (включая реальную отправку напоминаний о долге).
- **Phase 4 — Profile & UX Polish:** завершение профилей, редактирования контактных данных и доводка пользовательских сценариев на 6 языках.
- **Phase 5 — Release Candidate:** сквозной регрессионный прогон RC, финальная проверка безопасности/производительности и подготовка к Production-выпуску.
