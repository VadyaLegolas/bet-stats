---
phase: 16-paper-trading-journal
plan: 02
subsystem: domain
tags: [paper-trading, kelly, decimal-js, drawdown, sample-gate, correction-chains, pure-functions, tdd]

# Dependency graph
requires:
  - phase: 16-paper-trading-journal
    provides: journal-policy-v1, journal DTO contract and refusal codes (plan 16-01)
  - phase: 14-asian-handicap-and-exact-score-markets
    provides: five-way handicap breakdown, market registry, flat-one-unit-v1 and v2 identities
provides:
  - evaluateJournalAdmission and evaluateJournalCorrection (one selection rule, typed refusals)
  - kelly-v1 optimal fraction, stake decision and three-configuration preview
  - journal row statuses, two independent series, curves, drawdown, gated yield and ROI, correction chains
affects: [16-04, 16-05, 16-06, 16-09]

# Actuals (#2632): chars/4 over the realized diff 5e5687b..a356c3e (80 932 chars)
actuals:
  tokens: 20233
  tasks: 3
  commits: 6

commits: 6
plan_head_before: 5e5687b09b71243f826debd10ff165b5156e737d
plan_head_after: a356c3e3d82f41154ccbc66176dffef62c0260ef

tech-stack:
  added: []
  patterns:
    - "Journal rules are pure domain functions: time and bankroll basis arrive as arguments"
    - "Own Decimal clones per concern; the stake product is truncated so rounding down cannot be undone"
    - "A stored value that cannot be read is a typed error, never a silently missing trade"

key-files:
  created:
    - packages/domain/src/journal/admission.ts
    - packages/domain/src/journal/kelly.ts
    - packages/domain/src/journal/statistics.ts
    - tests/unit/journal-admission.test.ts
    - tests/unit/journal-kelly.test.ts
    - tests/unit/journal-statistics.test.ts
  modified:
    - packages/domain/src/index.ts

key-decisions:
  - "A CANCEL_RECORD row carries decimalOdds and modelProbability as empty strings: the contract types them as string and contract.ts is not changed in this plan"
  - "modelProbability is required by admission for every market, including Asian handicap, although handicap pricing uses only the breakdown"
  - "A series holding only cancelled trades is NOTHING_SETTLED; one holding only replaced rows is NO_TRADES"
  - "Chains are ordered by the record time of their latest row, then its id; rows inside a chain follow supersession order"
  - "kellyFromOutcomes takes and returns decimal strings, so no decimal.js type crosses the domain boundary"

patterns-established:
  - "The admission result is the single input of both the preview and the stake decision"
  - "Statuses are derived only from the head settlement receipt and its own value settlement"

requirements-completed: [JRN-01, JRN-02, JRN-03]  # copied from the plan; the IDs are shared with later Phase 16 plans, see REQUIREMENTS.md gate

coverage:
  - id: D1
    description: "Один отбор квитанции: годная даёт pricing, каждое нарушение даёт типизированный код в порядке JOURNAL_REFUSAL_CODES, разбивка АГ проверяется строго"
    requirement: "JRN-01"
    verification:
      - kind: unit
        ref: "tests/unit/journal-admission.test.ts#journal admission (D-05)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Исправление допускается только для действующей записи RECORD той же квитанции до начала матча и до результата"
    requirement: "JRN-03"
    verification:
      - kind: unit
        ref: "tests/unit/journal-admission.test.ts#journal correction rules (D-21)"
        status: pass
    human_judgment: false
  - id: D3
    description: "kelly-v1: f* по закрытой формуле и бисекцией для АГ, ставка вниз до 4 знаков, три отказа, предпросмотр трёх конфигураций"
    requirement: "JRN-01"
    verification:
      - kind: unit
        ref: "tests/unit/journal-kelly.test.ts"
        status: pass
    human_judgment: false
  - id: D4
    description: "Статусы, две независимые серии, кривые, два максимума просадки, yield и ROI по политикам с порогом 30"
    requirement: "JRN-02"
    verification:
      - kind: unit
        ref: "tests/unit/journal-statistics.test.ts"
        status: pass
    human_judgment: false
  - id: D5
    description: "Цепочки сохраняют все заменённые, отменённые и отменяющие записи с причиной; correctable только у действующей записи"
    requirement: "JRN-03"
    verification:
      - kind: unit
        ref: "tests/unit/journal-statistics.test.ts#journal chains (D-21, D-22)"
        status: pass
    human_judgment: false
  - id: D6
    description: "Крайние случаи JRN-02 (edge probe: unclassified/unresolved) и запреты плана с verification: judgment"
    requirement: "JRN-02"
    verification: []
    human_judgment: true
    rationale: "План оставляет пункт edge probe нерешённым до проверки фазы; запреты на показ недостаточной выборки и сокрытие строк помечены verification: judgment"

# Metrics
duration: 18min
completed: 2026-11-28
status: complete
---

# Phase 16 Plan 02: Правила и арифметика журнала симуляции Summary

**Отбор квитанции, `kelly-v1` и вся статистика журнала (статусы, серии, кривые, просадка, yield, ROI, цепочки исправлений) описаны чистыми функциями домена, закреплены 118 unit-тестами, написанными до кода.**

## Performance

- **Duration:** около 18 min
- **Started:** 2026-11-28T23:15:48Z
- **Completed:** 2026-11-28T23:33:00Z
- **Tasks:** 3
- **Files modified:** 7

## Accomplishments

- `admission.ts`: `evaluateJournalAdmission` (D-05) и `evaluateJournalCorrection` (D-21). Время только из аргумента `now`; нечитаемые даты отклоняются.
- `kelly.ts`: `kellyFromOutcomes`, `journalOptimalFraction`, `decideJournalStake`, `previewJournalStakes` (D-11, D-12). Примеры плана закреплены: `0.314285714285714286`, `7.8571`, `3.9285`, `0.25`, `6.25`.
- `statistics.ts`: `buildJournalSeries`, `buildJournalChains`, `realizedBankrollUnits`, `journalStateOf` (D-10, D-13..D-17, D-22). Общего итога по сериям и по правилам расчёта нет.

## Task Commits

1. **Task 1: отбор квитанции и правила исправления** - `d47ea23` (test), `bd89b63` (feat)
2. **Task 2: kelly-v1** - `7287282` (test), `15e8f3d` (feat)
3. **Task 3: статусы, серии, кривые, цепочки** - `ee01862` (test), `a356c3e` (feat)

**Plan metadata:** отдельный коммит `docs(16-02)`.

## TDD Gate Compliance

Каждая пара `test` -> `feat` в правильном порядке; REFACTOR не понадобился. Все RED-прогоны получили `RED_EVIDENCE_OK` от `check tdd-red-evidence` (отчёт JUnit).

| Задача | RED | Семантическая оценка |
|--------|-----|----------------------|
| 1 | 52 из 53 падают | целевой тест выполнился и упал на `toEqual`: заглушка отклоняла полную квитанцию |
| 2 | 23 из 25 падают | целевой тест упал на `toBe`: заглушка возвращала не f* |
| 3 | 39 из 40 падают | целевой тест упал на `toBe`: `NO_TRADES` вместо `AVAILABLE` |

Заглушки исходных файлов на время RED не коммитились: коммиты `test` содержат только тесты и сами по себе не загружаются (модуля ещё нет).

## Verification

| Проверка | Результат |
|----------|-----------|
| `journal-admission`, `journal-kelly`, `journal-statistics`, `clv-evaluation-only`, `financial-evaluation` (unit) | 159 passed |
| build domain; typecheck api и web | без ошибок |
| `pnpm typecheck` | 7 из 7 задач успешно |
| весь unit-проект | 98 файлов, 1773 passed |
| тесты web | 305 passed |
| `pnpm lint` | 7 из 7 задач, 0 ошибок, 9 предупреждений в web |

Не запускались: integration-проект, Playwright, `next build` (план их не требует, база не затрагивалась).

Критерии приёмки проверены по отдельности: в `admission.ts` нет `new Date()` без аргументов и `Date.now`; в тестах присутствуют все 14 кодов и значения `15.0000`, `10.00`, `7.50`, `150.00`, случаи 29 и 30; `kelly.ts` не вызывает `Decimal.set` и не импортирует CLV; `contract.ts`, `financial.ts`, `package.json`, `pnpm-lock.yaml` не менялись; в `packages/domain/src/journal` нет обращений к таблице сделок и к наблюдениям закрытия.

## Decisions Made

- Строка `CANCEL_RECORD` отдаёт `decimalOdds` и `modelProbability` пустыми строками: в контракте это `string`, а `contract.ts` в этом плане не изменяется. Планам 16-05 и 16-06: решать по статусу и не требовать непустые значения у такой строки.
- `modelProbability` обязательна и для АГ: в расчёт идёт только разбивка, но строка сделки показывает вероятность (согласовано с решением 16-01).
- Серия только с отменёнными сделками имеет состояние `NOTHING_SETTLED`; только с заменёнными - `NO_TRADES`.
- Цепочки упорядочены по времени записи последней строки (затем по id), строки внутри - по порядку замещения.
- `belowSampleGate` считается по числу рассчитанных сделок серии, `gateReached` - по каждому разрезу отдельно.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Проверка сохранённых чисел и типизированные ошибки**
- **Found during:** Tasks 1-3
- **Issue:** значения из базы непроверенные; `NaN` или `Infinity` прошли бы в статистику, коэффициент не больше 1 дал бы деление на ноль, а разветвлённая или зацикленная цепочка молча скрыла бы строки.
- **Fix:** ограниченный разбор десятичных строк в отборе; ошибки `INVALID_JOURNAL_PRICING`, `INVALID_BANKROLL`, `INVALID_JOURNAL_AMOUNT`, `JOURNAL_CHAIN_BROKEN`.
- **Files modified:** admission.ts, kelly.ts, statistics.ts
- **Verification:** отдельные unit-тесты на каждый случай.
- **Committed in:** `bd89b63`, `15e8f3d`, `a356c3e`

**2. [Rule 1 - Bug] Округление произведения ставки только вниз**
- **Found during:** Task 2
- **Issue:** с одним клоном `precision 60, ROUND_HALF_EVEN` произведение длиннее 60 значащих цифр могло округлиться вверх до округления ставки вниз (D-11, T-16-11).
- **Fix:** для произведения ставки отдельный клон с `ROUND_DOWN`; f* считается на клоне из плана.
- **Files modified:** packages/domain/src/journal/kelly.ts
- **Verification:** тест «never rounds a stake up, even beyond the working precision».
- **Committed in:** `15e8f3d`

---

**Total deviations:** 2 auto-fixed (1 missing critical, 1 bug). **Impact:** объём не расширен, файлы только из `files_modified`.

**Для 16-04:** функции статистики бросают ошибки с полем `code` (`UNKNOWN_SETTLEMENT_POLICY`, `UNKNOWN_SETTLEMENT_RESULT`, `UNKNOWN_SCOREABILITY`, `INVALID_JOURNAL_AMOUNT`, `JOURNAL_CHAIN_BROKEN`); чтение журнала должно отдавать на них 503, а не пустой результат. `JournalTradeFact.settlement` это вложенный объект `{ result, profitUnits, policyVersion }` или `null`.

## Known Stubs

Новых заглушек нет. Заглушки плана 16-01 (`toPendingChain`, приём только flat) остаются за планами 16-04 и 16-05 и уже внесены в `.planning/WINDOWS.md`.

## Issues Encountered

- Отчёт Vitest в формате TAP отклонён классификатором RED (`invalid_record`: многострочные значения ломают TAP); тот же прогон повторён с поддерживаемым отчётом JUnit.
- Крайние случаи JRN-02 по edge probe остаются нерешёнными и проверяются вручную на проверке фазы. Тестами покрыты пустая серия, одна сделка, 29 и 30 сделок, нулевая сумма ставок, отрицательный банкролл, равные начала матчей и неизвестные коды.

## Authentication Gates

Нет.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Домен готов для 16-04: отбор, ставка, предпросмотр и статистика экспортированы из `@bet-stats/domain`.
- До закрытия 16-04 отбор в API остаётся неполным (см. 16-01): боевую запись в журнал не начинать.

---
*Phase: 16-paper-trading-journal*
*Completed: 2026-11-28*

## Self-Check: PASSED

Все 6 созданных файлов найдены на диске; коммиты `d47ea23`, `bd89b63`, `7287282`, `15e8f3d`, `ee01862`, `a356c3e` являются предками HEAD и найдены `check evaluation-scope` для плана 16-02. Требования JRN-01..JRN-03 остаются `Pending`: `requirements.ready-ids` блокирует все три (их объявляют следующие планы фазы).
