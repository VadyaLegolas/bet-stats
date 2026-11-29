---
phase: 16-paper-trading-journal
plan: 08
subsystem: testing
tags: [paper-trading, postgres-trigger, check-constraint, advisory-lock, testcontainer, prisma, vitest]

# Dependency graph
requires:
  - phase: 16-paper-trading-journal
    provides: migration 20261128_phase16_paper_trades, guard_paper_trade, seedJournalCandidate (plan 16-01)
  - phase: 15-7-day-value-scanner
    provides: scanner seed helpers (single-insert unguarded receipt, odds, fixture)
  - phase: 07-ci-pipeline-quality-gates
    provides: mutation-rejection suite and the release integration harness run by the CI integration job
provides:
  - direct-SQL proof of every PaperTrade rule on real PostgreSQL (tests/integration/journal-schema.test.ts)
  - PaperTrade mutation rejection inside the suite of the CI integration job
  - insertPaperTradeRow and PaperTradeRowInput in tests/helpers/journal-seed.ts
affects: [16-04, 16-07]

# Actuals (#2632): chars/4 over the realized diff ab9b028..c9b98bc (36 664 chars).
actuals:
  tokens: 9166
  tasks: 2
  commits: 2

commits: 2
plan_head_before: ab9b028da7db14d59a39bdb8234bd87d8cc77584
plan_head_after: c9b98bca9a94960a616ea005e94e599d9599ab78

tech-stack:
  added: []
  patterns:
    - "A database refusal is asserted by the exact trigger message or constraint name, and the fixture rows are compared before and after"
    - "A writer race is forced by holding the first transaction open until pg_locks shows the second one waiting"

key-files:
  created:
    - tests/integration/journal-schema.test.ts
  modified:
    - tests/helpers/journal-seed.ts
    - tests/integration/mutation-rejection.test.ts

key-decisions:
  - "Migration 20261128_phase16_paper_trades passed every direct-SQL proof unchanged and is frozen from this plan on; a fix is a new migration (D-20)"

patterns-established:
  - "insertPaperTradeRow is the only test path that writes PaperTrade around the service"

requirements-completed: [JRN-01, JRN-03]  # copied from the plan; REQUIREMENTS.md marks an ID only after every plan declaring it has a SUMMARY

coverage:
  - id: D1
    description: "PaperTrade только на добавление: UPDATE и DELETE отклоняются сообщением immutable, три внешних ключа имеют ON DELETE RESTRICT, предшественника нельзя заместить дважды, recordedAt ставит база"
    requirement: "JRN-03"
    verification:
      - kind: integration
        ref: "tests/integration/journal-schema.test.ts#append-only storage (D-20)"
        status: pass
      - kind: integration
        ref: "tests/integration/journal-schema.test.ts#refuses to supersede one row twice through the unique predecessor"
        status: pass
    human_judgment: false
  - id: D2
    description: "Не больше одной активной строки на слот: slot occupied, slot revision mismatch, правила цепочки и гонка двух транзакций с ровно одним успехом"
    requirement: "JRN-03"
    verification:
      - kind: integration
        ref: "tests/integration/journal-schema.test.ts#one active row per slot (D-07, D-22)"
        status: pass
      - kind: integration
        ref: "tests/integration/journal-schema.test.ts#correction chain (D-21, D-22)"
        status: pass
      - kind: integration
        ref: "tests/integration/journal-schema.test.ts#insert race (D-07)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Триггер отклоняет чужую или непригодную квитанцию и снимок, вставку после начала матча (в том числе при часовом поясе базы Pacific/Auckland) и после появления результата; CHECK отклоняют значения вне journal-policy-v1"
    requirement: "JRN-01"
    verification:
      - kind: integration
        ref: "tests/integration/journal-schema.test.ts#lineage (D-05)"
        status: pass
      - kind: integration
        ref: "tests/integration/journal-schema.test.ts#timing (D-21)"
        status: pass
      - kind: integration
        ref: "tests/integration/journal-schema.test.ts#shape of a row (D-09)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Отклонение UPDATE и DELETE таблицы PaperTrade входит в набор, который выполняет задание integration в CI"
    requirement: "JRN-03"
    verification:
      - kind: integration
        ref: "tests/integration/mutation-rejection.test.ts#rejects PaperTrade mutation and removal as immutable"
        status: pass
    human_judgment: false
  - id: D5
    description: "Закоммиченный клиент Prisma совпадает с заново сгенерированным"
    verification:
      - kind: other
        ref: "prisma generate && git diff --exit-code -- packages/database/src/generated"
        status: pass
    human_judgment: false
  - id: D6
    description: "Крайние случаи JRN-03 (edge probe: unclassified/unresolved, review manually)"
    requirement: "JRN-03"
    verification: []
    human_judgment: true
    rationale: "Тесты покрывают UPDATE, DELETE, повторное замещение и гонку вставок, но пробой крайние случаи требования не классифицированы; пункт проверяется вручную на проверке фазы (план 16-07)"

# Metrics
duration: 14min
completed: 2026-11-29
status: complete
---

# Phase 16 Plan 08: Доказательства ограничений таблицы PaperTrade Summary

**Все правила таблицы `PaperTrade` доказаны прямым SQL на настоящем PostgreSQL 18, включая гонку вставок; отклонение UPDATE и DELETE добавлено в интеграционный набор CI, миграция не менялась.**

## Performance

- **Duration:** 14 min (от первой записи плана до SUMMARY)
- **Started:** 2026-11-28T23:56:43Z
- **Completed:** 2026-11-29T00:11:00Z
- **Tasks:** 2
- **Files modified:** 3

## Accomplishments

- `journal-schema.test.ts` (26 тестов, свой одноразовый контейнер, только `prisma migrate deploy`): immutable, `confdeltype = r`, lineage mismatch, after kickoff, after settlement, slot occupied, slot revision mismatch, predecessor mismatch, все достижимые CHECK по именам ограничений, замена `recordedAt` временем базы.
- Гонка D-07: пять одновременных пар транзакций на двух клиентах Prisma дают ровно один успех; принудительное чередование показывает, что ожидавший блокировку писатель видит зафиксированную строку (допущение A2 исследования подтверждено для READ COMMITTED).
- При REPEATABLE READ, где триггер строку победителя не видит, вставку останавливает индекс `PaperTrade_slot_revision_key`.
- `mutation-rejection.test.ts` получил отдельный будущий матч, строку журнала и тест «rejects PaperTrade mutation and removal as immutable»; существующие тесты не менялись.
- `insertPaperTradeRow` в сиде пишет все колонки в обход сервиса и принимает клиент транзакции.

## Task Commits

1. **Task 1: прямые SQL-доказательства ограничений** - `b80337d` (test)
2. **Task 2: CI-проверка отклонения мутаций и совпадение клиента Prisma** - `c9b98bc` (test)

**Plan metadata:** отдельный коммит `docs(16-08)`.

## Files Created/Modified

- `tests/integration/journal-schema.test.ts` - новые доказательства ограничений
- `tests/helpers/journal-seed.ts` - `PaperTradeRowInput`, `insertPaperTradeRow`
- `tests/integration/mutation-rejection.test.ts` - сид строки журнала и тест неизменяемости

`migration.sql` не изменялся: дефектов миграции не найдено, подтверждённый в 16-01 список не затронут.

## Verification

| Проверка | Результат |
|----------|-----------|
| `journal-schema.test.ts` (integration) | 26 passed |
| harness `verify-release-integration.mjs`: journal-schema, mutation-rejection, migration-empty | 43 passed, в выводе есть `Applying migration 20261128_phase16_paper_trades` |
| `PaperTrade.ts` на месте, `prisma generate`, `git diff --exit-code` по `src/generated` | расхождений нет |
| дополнительно: 11 интеграционных файлов, отобранных как использующие `DATABASE_URL`, через тот же harness | 76 passed, 1 failed по тайм-ауту в `calibration-full-loop` (свой контейнер, не связан с планом, записан в `deferred-items.md`) |
| `tsc --strict` по `journal-schema.test.ts` | ошибок в файлах журнала нет |

Критерии приёмки проверены: перечисленные в Task 1 проверки есть в файле и зелёные; имя теста Task 2 есть в `mutation-rejection.test.ts`; вывод migrate deploy содержит миграцию.

Не запускались: задание CI на GitHub (push не делался), полный integration-проект, unit и e2e. ESLint для каталога `tests` не выполнялся: в корне репозитория нет `eslint.config`.

Постоянная база и compose-контейнеры не затрагивались, `.env` не читался; тестовые контейнеры удалены.

## Что доказано косвенно

- `PaperTrade_slot_revision_check`: триггер отвечает раньше CHECK (slot revision mismatch), поэтому само ограничение проверено по определению в каталоге.
- Ветка триггера по `SettlementReceipt` отдельно не достижима: такая квитанция требует `ResultVersion` того же матча. Проверена ветка по `ResultVersion`.
- TRUNCATE строчный триггер не перехватывает (известно и принято в 16-01).

## Decisions Made

- Миграция `20261128_phase16_paper_trades` с этого момента не редактируется; исправления идут новой миграцией (D-20).

## Deviations from Plan

None - plan executed exactly as written.

Сверх перечня плана в тот же набор добавлены: расхождения строки с квитанцией и с JSON `receipt`, оба состояния не-ISSUED (`BUILDING`, `FAILED`), остальные CHECK и допустимые причины исправления, отмена после начала матча и после результата, проверка уникальных индексов и случай REPEATABLE READ. После первого зелёного прогона регулярные выражения для уникальности и CHECK сужены до точных имён ограничений по фактическим сообщениям базы (временная инструментовка теста снята до коммита).

## Issues Encountered

- Один тайм-аут вне объёма плана (см. Verification).

## Known Stubs

None. Заглушки из 16-01 этим планом не затрагивались.

## User Setup Required

None. Применение миграции к постоянной базе остаётся ручным шагом после подтверждения (план 16-07).

## Next Phase Readiness

- План 16-04 разблокирован: схема доказана, `insertPaperTradeRow` доступен.
- JRN-01 и JRN-03 остаются открытыми, пока не завершены остальные планы фазы, объявляющие их.

---
*Phase: 16-paper-trading-journal*
*Completed: 2026-11-29*

## Self-Check: PASSED

Три файла плана и этот SUMMARY найдены на диске; коммиты `b80337d` и `c9b98bc` являются предками HEAD и найдены `check evaluation-scope` для плана 16-08.
