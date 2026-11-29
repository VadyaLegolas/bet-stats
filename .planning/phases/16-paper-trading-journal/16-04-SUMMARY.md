---
phase: 16-paper-trading-journal
plan: 04
subsystem: api
tags: [paper-trading, nestjs, prisma-raw-sql, postgres-advisory-lock, idempotency, kelly, correction-chains, testcontainer]

# Dependency graph
requires:
  - phase: 16-paper-trading-journal
    provides: "16-01: PaperTrade table and trigger, JournalModule, contract and parseJournalCommand; 16-02: admission, kelly-v1, statistics; 16-03: perimeter and isolation guards; 16-08: direct-SQL proofs and insertPaperTradeRow"
  - phase: 14-asian-handicap-and-exact-score-markets
    provides: settlement pipeline with flat-one-unit-v1 and v2, stored handicap breakdown
  - phase: 15-7-day-value-scanner
    provides: definition of the latest receipt per fixture, market and selection, display order of markets and selections
provides:
  - "GET /internal/journal returns the full JournalResponse, optionally with ?receipt="
  - "POST /internal/journal/trades records flat and Kelly trades, cancels and replacements, with typed refusals (404, 409, 422)"
  - createPrismaJournalRepository with now, loadTrades, loadReceiptFacts and record
  - recordResultAndSettle and seedJournalExtendedCandidate test helpers
  - tests/integration/journal-api.test.ts (31 tests on real PostgreSQL)
affects: [16-05, 16-06, 16-07]

# Actuals (#2632): chars/4 over the realized diff 0ece46f..e75bf19 (100 292 chars).
actuals:
  tokens: 25073
  tasks: 3
  commits: 3

commits: 3
plan_head_before: 0ece46fcdf3f741855b5286e493cc971c040e2ae
plan_head_after: e75bf19195867d9a0519ac4b2e80a82e2643ec12

tech-stack:
  added: []
  patterns:
    - "A read is two statements: the stored rows with their head settlement, then the facts of the receipts they and the form need"
    - "One write path: advisory lock, idempotency from stored rows, domain rules, one insert; a refused insert is explained by re-read facts, never by error text"
    - "Each integration test works on its own database cloned from one migrated template"

key-files:
  created:
    - tests/integration/journal-api.test.ts
  modified:
    - apps/api/src/modules/journal/journal.repository.ts
    - apps/api/src/modules/journal/journal.service.ts
    - apps/api/src/modules/journal/journal.controller.ts
    - tests/helpers/journal-seed.ts
    - tests/integration/journal-tracer.test.ts

key-decisions:
  - "The repository exposes now(), so reads and writes share the one injected clock"
  - "A stored trade without odds or model probability fails the read with JOURNAL_UNAVAILABLE instead of disappearing"
  - "A replay needs the same receipt and the same Kelly fraction in the slot; another fraction is SLOT_OCCUPIED"
  - "Idempotency is checked before admission, so a stored trade is answered with 200 even after kickoff"
  - "A cancel needs no admission; a replacement passes the correction rule, the full admission rule and the free-slot check, in that order"

patterns-established:
  - "Journal refusals map to HTTP in one function: unknown identifier 404, taken slot or superseded row 409, other rules 422"

requirements-completed: [JRN-01, JRN-02, JRN-03]  # copied from the plan; REQUIREMENTS.md marks an ID only after every plan declaring it has a SUMMARY

coverage:
  - id: D1
    description: "GET /internal/journal отдаёт две серии, цепочки, доступные квитанции с предпросмотром трёх конфигураций и результат ?receipt= двумя SQL-запросами для 1 и 20 сделок"
    requirement: "JRN-02"
    verification:
      - kind: integration
        ref: "tests/integration/journal-api.test.ts#read model (D-08, D-10, D-13..D-19)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Итог сделки берётся из головной расчётной квитанции: настоящий конвейер даёт результат v1 и v2, исправление меняет показатели без изменения строки, VOID аннулирует, POSTPONED оставляет ожидание"
    requirement: "JRN-02"
    verification:
      - kind: integration
        ref: "tests/integration/journal-api.test.ts#read model: FINISHED then VOID voids the trade and removes it from every denominator"
        status: pass
      - kind: integration
        ref: "tests/integration/journal-api.test.ts#read model: a corrected result changes the figures and leaves the trade row unchanged"
        status: pass
    human_judgment: false
  - id: D3
    description: "Запись flat и Келли: каждый код отбора по HTTP, ставка по решению домена, сохранённая основа банкролла, повтор 200, конфликт 409, гонка с одной строкой"
    requirement: "JRN-01"
    verification:
      - kind: integration
        ref: "tests/integration/journal-api.test.ts#recording (D-05..D-07, D-09, D-11, D-12)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Отмена и смена режима добавляют ровно одну строку до начала матча и до результата; прежние строки не меняются, в серию входит только действующий конец цепочки"
    requirement: "JRN-03"
    verification:
      - kind: integration
        ref: "tests/integration/journal-api.test.ts#corrections (D-21, D-22)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Модуль журнала не достигает CLV-кода, к PaperTrade обращается только он, трассирующий путь и ограничения таблицы остаются зелёными"
    verification:
      - kind: unit
        ref: "tests/unit/journal-isolation.test.ts, tests/unit/clv-evaluation-only.test.ts"
        status: pass
      - kind: integration
        ref: "tests/integration/journal-tracer.test.ts, tests/integration/journal-schema.test.ts"
        status: pass
    human_judgment: false
  - id: D6
    description: "Крайние случаи JRN-01 (edge probe: unclassified/unresolved, review manually) и повтор подписанной записи после отмены или смены режима"
    requirement: "JRN-01"
    verification: []
    human_judgment: true
    rationale: "План оставляет пункт edge probe нерешённым до проверки фазы; поведение из раздела Threat Flags требует решения человека"

# Metrics
duration: 19min
completed: 2026-11-29
status: complete
---

# Phase 16 Plan 04: API журнала симуляции Summary

**Внутренний API журнала читает всё состояние двумя SQL-запросами из головных расчётных квитанций, записывает flat и Келли под общим с триггером advisory lock и исправляет сделки только новыми замещающими строками.**

## Performance

- **Duration:** около 19 min (от первой записи плана до SUMMARY)
- **Started:** 2026-11-29T00:42:36Z
- **Completed:** 2026-11-29T01:01:00Z
- **Tasks:** 3
- **Files modified:** 6

## Accomplishments

- `journal.repository.ts`: `loadTrades` (один запрос; головная `SettlementReceipt` по максимальной `revision`, из `ValueSettlement` только `result`, `profitUnits`, `policyVersion`), `loadReceiptFacts` (один запрос, определение «перекрыта» как в сканере плюс указатель supersession), транзакционная запись и исправления.
- `journal.service.ts`: сборка `JournalResponse`, строгий разбор query (`receipt` или ничего), HTTP-коды 400, 404, 409, 422, 503.
- Сид: `seedJournalExtendedCandidate`, `recordResultAndSettle` через настоящий расчётный конвейер.
- `journal-api.test.ts`: 31 тест (HTTP и прямые вызовы сервиса) на одноразовом `postgres:18-alpine`, база на каждый тест клонируется из мигрированного шаблона.
- `contract.ts`, миграция, `package.json` и `pnpm-lock.yaml` не менялись.

## Task Commits

1. **Task 1: полное чтение журнала** - `360bf18` (feat)
2. **Task 2: запись flat и Келли** - `5e0423c` (feat)
3. **Task 3: исправления новыми строками** - `e75bf19` (feat)

**Plan metadata:** отдельный коммит `docs(16-04)`.

## Files Created/Modified

- `apps/api/src/modules/journal/journal.repository.ts` - чтение, запись, исправления
- `apps/api/src/modules/journal/journal.service.ts` - сборка ответа, разбор query, коды ошибок
- `apps/api/src/modules/journal/journal.controller.ts` - query передаётся в чтение
- `tests/helpers/journal-seed.ts` - расширенные рынки и расчёт результата
- `tests/integration/journal-api.test.ts` - новые доказательства
- `tests/integration/journal-tracer.test.ts` - одно ожидание (см. Deviations)

## Verification

| Проверка | Результат |
|----------|-----------|
| `journal-api.test.ts -t "read model:"` после Task 1 | 11 passed |
| `journal-api.test.ts -t "record:"` после Task 2 | 10 passed, 11 skipped (другой префикс) |
| `journal-api`, `journal-tracer`, `journal-schema` (integration) после Task 3 | 3 файла, 58 passed, skipped нет |
| build domain и database; typecheck и lint API | без ошибок |
| `journal-isolation`, `clv-evaluation-only` (unit) | 59 passed |
| `pnpm typecheck` | 7 из 7 задач успешно |
| весь unit-проект | 99 файлов, 1851 passed |

Критерии приёмки проверены: статус `VOIDED` и `voided: 1` после FINISHED и VOID; 2 запроса для 1 и 20 сделок; в репозитории нет имени `current_value_settlements`; `git diff` по `contract.ts` пуст; тест гонки видит одну строку в слоте; `stakeUnits` и `bankrollBasisUnits` прежних строк не меняются после исправления результата; каждая успешная мутация добавляет одну строку.

Тесты написаны после кода и прошли с первого запуска; внесением дефектов их способность падать не проверялась.

Не запускались: тесты web, Playwright, `next build`, полный integration-проект. ESLint для каталога `tests` не выполнялся (в корне нет `eslint.config`). Постоянная база и compose-контейнеры не затрагивались, `.env` не читался; тестовые контейнеры удалены.

## Decisions Made

- `JournalRepository.now()` отдаёт инъектированный clock: второй параметр конструктора сервиса не нужен.
- Повтор записи требует той же квитанции и той же доли Келли; ¼ и ⅛ одной квитанции делят слот KELLY.
- Идемпотентность проверяется раньше отбора и ставки: уже сохранённая сделка отвечает 200 и после начала матча.
- Сделки внутри транзакции читаются только для Келли и исправлений; flat без предшественника от них не зависит.
- Строка `CANCEL` пишет в `receipt` пустые поля ставки и не содержит коэффициента и вероятности.
- Advisory lock общий на (матч, рынок, выбор). Записи Келли по разным квитанциям не сериализуются: основа меняется только расчётом, открытые позиции по D-11 не вычитаются.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Ожидание трассирующего теста от заглушки 16-01**
- **Found during:** Task 1
- **Issue:** `journal-tracer.test.ts` ожидал `correctable: false`; это было поведение заглушки. Полная модель чтения помечает ожидающую сделку до начала матча как исправимую, а verify Task 3 требует зелёный трассирующий набор.
- **Fix:** одно значение изменено на `true`.
- **Files modified:** tests/integration/journal-tracer.test.ts (нет в `files_modified`)
- **Verification:** 58 passed.
- **Committed in:** `360bf18`

**2. [Rule 2 - Missing Critical] Строка без коэффициента или вероятности**
- **Found during:** Task 1
- **Issue:** внутреннее соединение молча убрало бы такую сделку из журнала и статистики.
- **Fix:** `LEFT JOIN` и ошибка `JOURNAL_ROW_INCOMPLETE`, клиенту уходит 503 `JOURNAL_UNAVAILABLE`.
- **Files modified:** apps/api/src/modules/journal/journal.repository.ts
- **Verification:** typecheck; отдельного теста на этот отказ нет.
- **Committed in:** `360bf18`

---

**Total deviations:** 2 auto-fixed (1 blocking, 1 missing critical). **Impact:** объём не расширен.

Сверх перечня плана добавлены тесты: инъектированный clock, 503 без внутренних подробностей, `STAKE_ROUNDS_TO_ZERO`, отказ вставки триггером при отставших часах приложения (запись и отмена), гонка исправлений.

## Threat Flags

| Flag | File | Description |
|------|------|-------------|
| threat_flag: replay | apps/api/src/modules/journal/journal.repository.ts | T-16-17 закрыт не полностью. После отмены или смены режима старый слот свободен, поэтому повтор исходного подписанного запроса RECORD в пятиминутном окне подписи добавит новую сделку. Это следует из D-07 в том виде, как он задан планом (после отмены квитанция записывается заново); отличить повтор от намеренной новой записи без одноразового идентификатора запроса API не может. Поведение по коду; тест «after a cancel the same receipt is recorded again» показывает тот же путь. До начала матча такую сделку можно отменить. |

## Issues Encountered

- Из ветки восстановления после отказа вставки тестами покрыт только `FIXTURE_STARTED`. Ветки `FIXTURE_SETTLED` и занятого слота после неудачной вставки требуют писателя в обход advisory lock или гонки с расчётом и не прогонялись.
- Время ответа на большом числе доступных квитанций АГ (бисекция Келли на каждый предпросмотр) не измерялось; постраничности нет (T-16-20 принят планом).
- Крайние случаи JRN-01 по edge probe остаются нерешёнными и проверяются вручную на проверке фазы.

## Known Stubs

Заглушки репозитория и сервиса из 16-01 закрыты этим планом (записи 29 и 30 в `.planning/WINDOWS.md`). Остаётся минимальное тело страницы `apps/web/app/internal/journal/journal-client.tsx` (запись 31, план 16-05). Новых заглушек нет.

## Authentication Gates

Нет.

## User Setup Required

None - no external service configuration required. Применение миграции к постоянной базе остаётся ручным шагом (план 16-07).

## Next Phase Readiness

- Для 16-05 и 16-06: `availableReceipts` и `chains` уже упорядочены; `occupied` в предпросмотре исправления не учитывает собственный слот строки; отмена доступна для любой `correctable` строки, даже если все предпросмотры отказывают; строка `CANCEL_RECORD` отдаёт `decimalOdds` и `modelProbability` пустыми.
- Ответ мутации: 201 новая строка, 200 повтор, тело ошибки `{ code }`; у отмены `stakeUnits` равен `null`.
- Для 16-07: `recordResultAndSettle` требует начала матча при сиде раньше «сейчас плюс 2 часа 55 минут» и не меняет `Fixture.status`.
- JRN-01..JRN-03 объявляют и следующие планы фазы.

---
*Phase: 16-paper-trading-journal*
*Completed: 2026-11-29*

## Self-Check: PASSED

Шесть файлов плана и этот SUMMARY найдены на диске; коммиты `360bf18`, `5e0423c` и `e75bf19` являются предками HEAD и найдены `check evaluation-scope` для плана 16-04.
