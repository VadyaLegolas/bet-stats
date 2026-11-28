---
phase: 16-paper-trading-journal
plan: 01
subsystem: api
tags: [paper-trading, prisma, postgres-trigger, nestjs, nextjs-route-handler, operator-gateway, csrf, testcontainer]

# Dependency graph
requires:
  - phase: 03-forecast-value-snapshots
    provides: immutable ValueReceipt, ManualOddsSelection and ForecastSnapshot rows
  - phase: 08-backups
    provides: signed operator gateway pattern and fail-closed operator web proxy
  - phase: 15-7-day-value-scanner
    provides: scanner seed helpers reused by the journal seed
provides:
  - append-only PaperTrade table with guard_paper_trade trigger (migration 20261128_phase16_paper_trades)
  - journal-policy-v1, kelly-v1 identity, journal DTO contract and parseJournalCommand
  - JournalModule with GET /internal/journal and POST /internal/journal/trades (flat record only)
  - protected journal paths and x-operator-gateway-host stamp in the operator gateway
  - verifyIngressRequest and isSameOriginMutation, signed proxy /internal-api/journal, page /internal/journal
  - seedJournalCandidate test helper
affects: [16-02, 16-03, 16-04, 16-05, 16-06, 16-07, 16-08, 16-09]

# Actuals (#2632): chars/4 over the whole realized diff 820f315..13c04f6 (1 132 083 chars). Most of it is the generated
# Prisma client; the hand-written part alone is 70 230 chars = 17 558 tokens.
actuals:
  tokens: 283021
  tasks: 2
  commits: 1

commits: 1
plan_head_before: 820f31524b4fdb1b9023ee4279b4ddd9201f1667
plan_head_after: 13c04f6ec697b414c1bf13974abb1df5354b49d3

tech-stack:
  added: []
  patterns:
    - "Append-only chain per slot: slotRevision, unique slot index and advisory lock shared by API and trigger"
    - "Same-origin check of a mutation against the browser Host stamped by the gateway"
    - "Write parameters travel in the signed query; the request body is never read"

key-files:
  created:
    - packages/database/prisma/migrations/20261128_phase16_paper_trades/migration.sql
    - packages/database/src/generated/prisma/models/PaperTrade.ts
    - packages/domain/src/journal/policy.ts
    - packages/domain/src/journal/contract.ts
    - apps/api/src/modules/journal/journal.repository.ts
    - apps/api/src/modules/journal/journal.service.ts
    - apps/api/src/modules/journal/journal.controller.ts
    - apps/api/src/modules/journal/journal.module.ts
    - "apps/web/app/internal-api/journal/[[...path]]/route.ts"
    - apps/web/app/internal/journal/page.tsx
    - apps/web/app/internal/journal/journal-client.tsx
    - tests/helpers/journal-seed.ts
    - tests/integration/journal-tracer.test.ts
  modified:
    - packages/database/prisma/schema.prisma
    - packages/domain/src/index.ts
    - apps/api/src/app.module.ts
    - infra/operator-gateway/security.mjs
    - infra/operator-gateway/server.mjs
    - apps/web/src/security/operator-proxy-authorization.ts
    - tests/integration/migration-empty.test.ts

key-decisions:
  - "2026-11-28: user chose approve-append-only (D-20, PaperTrade schema, context items 1-7) with no amendments"
  - "JournalCurvePoint fixtureId, homeTeam, awayTeam and kickoffAt are all null at the starting point"
  - "A missing odds selection or model probability is refused as RECEIPT_DATA_UNAVAILABLE before any insert"

patterns-established:
  - "Only apps/api/src/modules/journal touches PaperTrade (D-23)"
  - "Journal proxy has a closed route list and forwards only x-operator-credential"

requirements-completed: []  # JRN-01, JRN-03, JRN-04 are shared with later Phase 16 plans (requirements.ready-ids blocks all three)

coverage:
  - id: D1
    description: "Фиксированная сделка по квитанции VALUE_CANDIDATE записывается без тела запроса через шлюз, web-прокси, API и PostgreSQL (одна строка, stakeUnits 1, slotRevision 1, повтор отвечает 200) и читается обратно в статусе PENDING"
    requirement: "JRN-01"
    verification:
      - kind: integration
        ref: "tests/integration/journal-tracer.test.ts#tracer"
        status: pass
    human_judgment: false
  - id: D2
    description: "Мутация принимается только same-origin; запросы в обход шлюза и без credential получают 404"
    requirement: "JRN-04"
    verification:
      - kind: integration
        ref: "tests/integration/journal-tracer.test.ts#tracer"
        status: pass
    human_judgment: false
  - id: D3
    description: "Миграция PaperTrade применяется prisma migrate deploy на реальном PostgreSQL и создаёт триггер PaperTrade_guarded_append_only; отклонение каждого нарушения прямым SQL доказывает план 16-08"
    requirement: "JRN-03"
    verification:
      - kind: integration
        ref: "tests/integration/migration-empty.test.ts#Phase 16: installs the guarded append-only trigger of the operator journal table"
        status: pass
    human_judgment: false
  - id: D4
    description: "Файлы журнала не достигают CLV-кода и наблюдений закрытия, копирайт-гарды зелёные"
    requirement: "JRN-04"
    verification:
      - kind: unit
        ref: "tests/unit/clv-evaluation-only.test.ts, tests/unit/responsible-copy.test.ts"
        status: pass
    human_judgment: false
  - id: D5
    description: "Субъект оператора не сохраняется и не пересылается в API журнала; сделка недоступна для записи после начала матча или расчёта"
    verification: []
    human_judgment: true
    rationale: "Запреты плана помечены verification: judgment. Отсутствие колонки и пересылки субъекта проверено по коду; поведение триггера после начала матча и расчёта в этом плане не прогонялось, прямые SQL-проверки добавляет план 16-08"
  - id: D6
    description: "Страница /internal/journal показывает цепочки со ставкой и пометкой симуляции"
    verification: []
    human_judgment: true
    rationale: "Страница проверена только компиляцией типов и линтом, в браузере не открывалась; next build не запускался"

# Metrics
duration: 18min
completed: 2026-11-28
status: complete
---

# Phase 16 Plan 01: Трассирующий путь журнала симуляции Summary

**Фиксированная сделка по квитанции проходит от POST без тела через настоящий операторский шлюз, same-origin web-прокси и `JournalModule` до таблицы `PaperTrade` под триггером только на добавление и читается обратно тем же путём.**

## Performance

- **Duration:** 18 min (продолжение после контрольной точки)
- **Started:** 2026-11-28T22:49:43Z
- **Completed:** 2026-11-28T23:08:01Z
- **Tasks:** 2 (решение и трассировка)
- **Files modified:** 28 (19 вручную, 9 сгенерированный клиент Prisma)

## Решение Task 1 (checkpoint:decision, gate="blocking-human")

- **Дата:** 2026-11-28
- **Выбор человека:** `approve-append-only`. Поправок нет.
- **Что было показано:** оркестратор показал пользователю в чате полный список из context (пункты 1-7 и перечень того, что база не проверяет).
- **Порядок:** до записи выбора в рабочем дереве не было изменений под `packages/database/prisma` (перед первой правкой `git status packages/` был пуст).
- **Границы одобрения:** только решение о схеме из Task 1.

Файлов и коммита у Task 1 нет.

## Accomplishments

- Миграция `20261128_phase16_paper_trades`: таблица, CHECK, уникальный индекс слота `PaperTrade_slot_revision_key`, функция `guard_paper_trade` с семью сообщениями об ошибках и триггер `PaperTrade_guarded_append_only`. Применена командой `prisma migrate deploy` только в одноразовых контейнерах тестов `postgres:18-alpine`; постоянная база и compose-контейнеры не затрагивались, `.env` не читался.
- Домен `journal`: `journal-policy-v1`, `kelly-v1`, закрытые перечисления, DTO и строгий `parseJournalCommand`.
- API: `JournalModule` под `OperatorGuard`, идемпотентная запись под общим с триггером advisory lock, чтение одним SQL-запросом.
- Периметр: защищённые префиксы и штамп `x-operator-gateway-host` в шлюзе, `verifyIngressRequest` и `isSameOriginMutation`, прокси с закрытым списком маршрутов, страница `/internal/journal`.

## Task Commits

1. **Task 1: решение D-20 о таблице PaperTrade** - без коммита (изменений файлов нет)
2. **Task 2: трассирующий путь** - `13c04f6` (feat)

**Plan metadata:** отдельный коммит `docs(16-01)`.

## Verification

| Проверка | Результат |
|----------|-----------|
| `journal-tracer.test.ts -t "tracer"` (integration) | 1 passed, повторный прогон tracer-гейта после коммита тоже 1 passed |
| build domain и database, typecheck api и web | без ошибок |
| `clv-evaluation-only`, `responsible-copy`, `operator-gateway`, `scanner-guards` (unit) | 69 passed |
| `migration-empty.test.ts` (integration) | 8 passed |
| `pnpm typecheck` | 7 из 7 задач успешно |
| весь unit-проект | 1655 passed |
| тесты web | 305 passed |
| `operator-gateway.test.ts` и `operator-gateway-deployment.test.ts` (integration) | 31 passed |
| `pnpm lint` | 0 ошибок, 9 предупреждений; среди показанных в хвосте вывода файлов журнала нет |

Tracer-гейт: активен auto-режим (`workflow.auto_advance`), `<verify>` перезапущен целиком и прошёл. Расширяющих задач после трассировки в плане нет.

Не запускались: полный integration-проект, Playwright, `next build`.

Критерии приёмки Task 2 проверены по отдельности: строки в `security.mjs` и `server.mjs` на месте; `route.ts` экспортирует только `GET` и `POST`; в `page.tsx` нет `fetch`; все имена и сообщения есть в миграции; колонки субъекта оператора нет; под `src/generated` изменились ровно 9 файлов из `files_modified`; `package.json` и `pnpm-lock.yaml` не менялись.

## Decisions Made

- `JournalCurvePoint`: у точки старта `null` не только `kickoffAt`, но и `fixtureId`, `homeTeam`, `awayTeam`.
- `decimalOdds` и `modelProbability` в `JournalTradeRow` объявлены обязательными строками: строка без них не записывается.
- `GET /internal/journal` в этом плане не читает query вовсе; параметр `receipt` добавляет план 16-04.
- Имена массивов, не названные планом: `JOURNAL_ROW_STATUSES`, `JOURNAL_STATES`, `JOURNAL_SERIES_STATES`; тип `JournalOutcome`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Отказ при отсутствии коэффициента или вероятности**
- **Found during:** Task 2
- **Issue:** план перечислил для этого пути только коды квитанции и слота, а `modelProbability` квитанции в базе допускает `NULL`.
- **Fix:** репозиторий отвечает `RECEIPT_DATA_UNAVAILABLE` (422) до вставки.
- **Files modified:** apps/api/src/modules/journal/journal.repository.ts
- **Verification:** typecheck; отдельного теста на этот отказ нет.
- **Committed in:** `13c04f6`

Дополнительно трассирующий тест проверяет больше требуемого: отсутствующий и `null` Origin, `Sec-Fetch-Site` same-site и cross-site, подделанный клиентом `x-operator-gateway-host`, лишний параметр query (400) и отсутствие обращений к API при отказах.

**Total deviations:** 1 auto-fixed (1 missing critical). **Impact:** объём не расширен.

## Known Stubs

Все три запланированы и внесены в `.planning/WINDOWS.md`.

| Файл | Что временно | Кто закрывает |
|------|--------------|---------------|
| apps/api/src/modules/journal/journal.repository.ts (`toPendingChain`) | каждая строка это отдельная цепочка `PENDING`, без расчётов, `correctable: false` | 16-04 |
| apps/api/src/modules/journal/journal.service.ts (`record`) | принимается только flat без предшественника; Келли и исправления дают 400 | 16-04 |
| apps/web/app/internal/journal/journal-client.tsx | минимальное тело страницы | 16-05 |

## Issues Encountered

Ограничения до плана 16-04 (отбор D-05 ещё неполный):

- Перекрытую более новой квитанцию и квитанцию матча не в статусе `SCHEDULED` (с будущим началом) API сейчас запишет: ни база (по одобренной схеме), ни код этого пути это не проверяют. Строки `PaperTrade` неизменяемы, поэтому боевую запись в журнал лучше не начинать до плана 16-04.
- Отказы триггера (после начала матча, есть результат, не тот вид прогноза) пока приходят как 503 `JOURNAL_UNAVAILABLE`, а не как типизированный код.

## Authentication Gates

Нет.

## User Setup Required

Новых переменных окружения нет. Для рабочего стека позже понадобится применить миграцию (`prisma migrate deploy`) и перезапустить шлюз, web и API; в этом плане это не делалось.

## Next Phase Readiness

- Контракт DTO и политика журнала готовы для 16-02, 16-04 и 16-09.
- План 16-08 должен доказать ограничения миграции прямым SQL; до его закрытия допустимо только исправление дефекта в этой миграции.
- JRN-01, JRN-03 и JRN-04 остаются `Pending`: их объявляют и следующие планы фазы.

---
*Phase: 16-paper-trading-journal*
*Completed: 2026-11-28*

## Self-Check: PASSED

Все 13 созданных ключевых файлов найдены на диске; коммит `13c04f6` является предком HEAD и найден `check evaluation-scope` для плана 16-01.
